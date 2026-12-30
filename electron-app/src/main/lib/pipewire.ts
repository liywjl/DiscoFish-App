import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { IsDescendant } from "./linuxApps";

const execFileAsync = promisify(execFile);

/** Labels for the synthetic entry that captures the default sink's monitor. */
export const SYSTEM_AUDIO_NAME = "System Audio";
export const SYSTEM_AUDIO_TITLE = "All desktop audio";

const PW_DUMP_TIMEOUT_MS = 5_000;
const DEFAULT_SINK_KEY = "default.audio.sink";
/** pw-dump on a busy graph can be a few hundred KB. */
const PW_DUMP_MAX_BUFFER = 32 * 1024 * 1024;

type PwProps = Record<string, unknown>;

export type PwObject = {
	id?: number;
	type?: string;
	info?: { props?: PwProps; state?: string };
	metadata?: Array<{ key?: string; value?: unknown }>;
};

/**
 * A capturable audio target. `serial` is PipeWire's `object.serial`, which is
 * what `pw-record --target` expects, and doubles as the u32 stream id in the
 * helper protocol: it is unique per graph object and never reused, whereas
 * `application.process.id` is absent on some clients and shared across streams.
 *
 * The host UI picks inputs from the window list, so every target is surfaced as
 * a "window": `appName`/`title` become the `ownerAppName - title` label, and
 * `serial` becomes the windowID. `title` is never empty — the UI drops
 * untitled windows.
 */
export type AudioTarget = {
	serial: number;
	appName: string;
	title: string;
	/** Process id when the client reports one. Serials share the same number range. */
	pid: number | null;
	/** application.process.binary, when reported — used to match a stream to an app. */
	binary: string | null;
	/** App id of the Flatpak sandbox the stream's client runs in. */
	flatpakId?: string;
	/** PipeWire has stopped the stream, as a player does when it pauses. */
	paused?: boolean;
};

function props(obj: PwObject): PwProps {
	return obj?.info?.props ?? {};
}

function str(value: unknown): string | null {
	return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** object.serial arrives as a number, but tolerate the string form. */
function serialOf(obj: PwObject): number | null {
	const raw = props(obj)["object.serial"];
	const n = typeof raw === "string" ? Number(raw) : raw;
	if (
		typeof n !== "number" ||
		!Number.isInteger(n) ||
		n < 0 ||
		n > 0xffffffff
	) {
		return null;
	}
	return n;
}

function isNode(obj: PwObject): boolean {
	return obj?.type === "PipeWire:Interface:Node";
}

function mediaClass(obj: PwObject): string | null {
	return str(props(obj)["media.class"]);
}

/** Name of the user's default sink, per the PipeWire metadata object. */
export function parseDefaultSinkName(objects: PwObject[]): string | null {
	const value = defaultSinkValues(objects).find(isSinkNameValue);
	return value === undefined ? null : sinkNameOf(value);
}

type SinkNameValue = string | Record<string, unknown>;

function isMetadata(obj: PwObject): boolean {
	return obj?.type === "PipeWire:Interface:Metadata";
}

function defaultSinkValues(objects: PwObject[]): unknown[] {
	return objects
		.filter(isMetadata)
		.flatMap((obj) => obj.metadata ?? [])
		.filter((entry) => entry?.key === DEFAULT_SINK_KEY)
		.map((entry) => entry.value);
}

function isSinkNameValue(value: unknown): value is SinkNameValue {
	return typeof value === "string" || (!!value && typeof value === "object");
}

function sinkNameOf(value: SinkNameValue): string | null {
	// Value is usually {name: "..."} but older servers emit a bare string.
	return typeof value === "string" ? str(value) : str(value.name);
}

/**
 * The default sink, used for whole-system capture. Targeting a sink with
 * pw-record captures its monitor, so this picks up everything being played.
 */
export function parseSystemAudioTarget(
	objects: PwObject[],
): AudioTarget | null {
	const sinks = objects.filter(
		(obj) => isNode(obj) && mediaClass(obj) === "Audio/Sink",
	);
	if (sinks.length === 0) return null;

	const defaultName = parseDefaultSinkName(objects);
	const preferred =
		sinks.find((sink) => str(props(sink)["node.name"]) === defaultName) ??
		sinks[0];

	const serial = serialOf(preferred);
	return serial === null
		? null
		: {
				serial,
				appName: SYSTEM_AUDIO_NAME,
				title: SYSTEM_AUDIO_TITLE,
				pid: null,
				binary: null,
			};
}

function appNameOf(obj: PwObject): string {
	const p = props(obj);
	return (
		str(p["application.name"]) ??
		str(p["node.description"]) ??
		str(p["application.process.binary"]) ??
		str(p["node.name"]) ??
		str(p["media.name"]) ??
		"Unknown"
	);
}

/** Falls back to the app name so the title is never empty. */
function titleOf(obj: PwObject, appName: string): string {
	const p = props(obj);
	return str(p["media.name"]) ?? str(p["node.description"]) ?? appName;
}

function pidOf(obj: PwObject): number | null {
	const raw = props(obj)["application.process.id"];
	const n = typeof raw === "string" ? Number(raw) : raw;
	return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}

function isClient(obj: PwObject): boolean {
	return obj?.type === "PipeWire:Interface:Client";
}

/**
 * The stream with its client's process filled in. Programs playing through
 * PipeWire's ALSA plugin, or to PipeWire directly, report their process only on
 * the client, so without it their stream matches no app. The connection's pid
 * is preferred: a sandboxed client reports one from its own pid namespace.
 */
function withClientProcess(
	stream: PwObject,
	clientsById: Map<number | undefined, PwObject>,
): PwObject {
	const client = clientsById.get(Number(props(stream)["client.id"]));
	const p = props(client ?? {});
	const clientProcess = {
		"application.process.id":
			p["pipewire.sec.pid"] ?? p["application.process.id"],
		"application.process.binary": p["application.process.binary"],
		"pipewire.access.portal.app_id": p["pipewire.access.portal.app_id"],
	};
	return {
		...stream,
		info: { ...stream.info, props: { ...clientProcess, ...props(stream) } },
	};
}

const STOPPED_NODE_STATES = new Set(["idle", "suspended"]);

function isStopped(node: PwObject): boolean {
	return STOPPED_NODE_STATES.has(node.info?.state ?? "");
}

/**
 * Applications currently playing audio. PipeWire only exposes a stream node
 * while an app actually holds an audio stream, so an idle app is absent here —
 * unlike macOS, which lists every running app.
 */
export function parseAppStreams(objects: PwObject[]): AudioTarget[] {
	const clientsById = new Map(
		objects.filter(isClient).map((client) => [client.id, client]),
	);
	const streams = objects
		.filter((obj) => isNode(obj) && mediaClass(obj) === "Stream/Output/Audio")
		.map((stream) => withClientProcess(stream, clientsById));

	const targets: AudioTarget[] = [];
	for (const stream of streams) {
		const serial = serialOf(stream);
		if (serial === null) continue;
		const appName = appNameOf(stream);
		const target: AudioTarget = {
			serial,
			appName,
			title: titleOf(stream, appName),
			pid: pidOf(stream),
			binary:
				str(props(stream)["application.process.binary"])?.toLowerCase() ?? null,
			flatpakId:
				str(props(stream)["pipewire.access.portal.app_id"]) ?? undefined,
		};
		if (isStopped(stream)) target.paused = true;
		targets.push(target);
	}

	// One app can hold several streams (browser tabs, a game's music + SFX bus).
	// The UI labels rows "appName - title" and resolves a click by matching that
	// label, so identical labels would make every duplicate unselectable but the
	// first. Only disambiguate when the pair actually collides.
	const counts = new Map<string, number>();
	for (const t of targets) {
		const key = `${t.appName}\0${t.title}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}

	return targets.map((t) => {
		const key = `${t.appName}\0${t.title}`;
		if ((counts.get(key) ?? 0) < 2) return t;
		return { ...t, title: `${t.title} #${t.serial}` };
	});
}

function normalize(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, "");
}

/**
 * Whether a PipeWire stream belongs to `app`.
 *
 * Deliberately tries several signals: apps report themselves inconsistently and
 * multi-process apps play from a child (Firefox's audio comes from a content
 * process, not the pid we listed), so a plain pid compare misses. Matching on
 * any of binary / name / pid-ancestry covers those layouts without depending on
 * a given app's internals.
 *
 * A child whose binary is another installed app, such as a browser opened from
 * a chat app's link, belongs to that app rather than to its launcher, and so
 * does whatever that app starts.
 */
export function streamBelongsToApp(
	stream: Pick<AudioTarget, "appName" | "binary" | "pid" | "flatpakId">,
	app: { name: string; binary: string; pid: number; flatpakId?: string },
	isDescendant: IsDescendant,
	installedBinaries: ReadonlySet<string> = new Set(),
): boolean {
	// A sandboxed client reports a pid from inside its sandbox, and the program
	// playing may be one the app started under another name, as a game launcher
	// does. pipewire-pulse and PipeWire name the sandbox instead.
	if (stream.flatpakId) return stream.flatpakId === app.flatpakId;
	if (stream.binary && stream.binary === app.binary.toLowerCase()) return true;
	const streamName = normalize(stream.appName);
	if (streamName && streamName === normalize(app.name)) return true;
	if (startsWithWord(stream.appName, app.binary)) return true;
	if (stream.binary && installedBinaries.has(stream.binary)) return false;
	const appBinary = app.binary.toLowerCase();
	const isOtherApp = (binary: string) =>
		binary !== appBinary && installedBinaries.has(binary);
	return stream.pid !== null && isDescendant(stream.pid, app.pid, isOtherApp);
}

/**
 * Snap/flatpak names drift from the binary ("firefox" vs "Firefox Web
 * Browser"), but only as a whole word: "obs" must not claim "Obsidian".
 */
function startsWithWord(name: string, word: string): boolean {
	const lowerName = name.trim().toLowerCase();
	const lowerWord = word.toLowerCase();
	if (!lowerWord || !lowerName.startsWith(lowerWord)) return false;
	const next = lowerName[lowerWord.length];
	return next === undefined || !/[a-z0-9]/.test(next);
}

function parsePwDump(stdout: string): PwObject[] {
	const parsed = JSON.parse(stdout);
	return Array.isArray(parsed) ? (parsed as PwObject[]) : [];
}

/** Snapshot the PipeWire graph. Returns null if pw-dump is missing or fails. */
async function dumpGraph(): Promise<PwObject[] | null> {
	try {
		const { stdout } = await execFileAsync("pw-dump", [], {
			timeout: PW_DUMP_TIMEOUT_MS,
			maxBuffer: PW_DUMP_MAX_BUFFER,
			// pw-dump writes numbers in the user's numeric locale and only turns a
			// decimal comma into a dot, so Pashto's "٫" would break the JSON.
			// Names pass through as bytes in any locale.
			env: { ...process.env, LC_ALL: "C" },
		});
		return parsePwDump(stdout);
	} catch (err) {
		console.warn("[pipewire] pw-dump failed:", (err as Error).message);
		return null;
	}
}

/** Streams currently playing audio, for matching against a selected app. */
export async function dumpAppStreams(): Promise<AudioTarget[]> {
	return parseAppStreams((await dumpGraph()) ?? []);
}

export type AudioGraph = {
	system: AudioTarget | null;
	streams: AudioTarget[];
	/** The snapshot failed, so empty lists say nothing about what is playing. */
	unavailable?: boolean;
};

/** Both halves of the graph from a single pw-dump, for callers needing each. */
export async function dumpAudioGraph(): Promise<AudioGraph> {
	const objects = await dumpGraph();
	if (objects === null) return { system: null, streams: [], unavailable: true };
	return {
		system: parseSystemAudioTarget(objects),
		streams: parseAppStreams(objects),
	};
}

async function isExecutableFile(file: string): Promise<boolean> {
	try {
		await access(file, constants.X_OK);
		return (await stat(file)).isFile();
	} catch {
		return false;
	}
}

async function isOnSearchPath(
	tool: string,
	searchPath: string,
): Promise<boolean> {
	const directories = searchPath.split(path.delimiter).filter(Boolean);
	for (const directory of directories) {
		if (await isExecutableFile(path.join(directory, tool))) return true;
	}
	return false;
}

const RECORDER_RAW_FLAG_SINCE = [1, 3, 81];
const RECORDER_MINIMUM = [0, 3, 52];
export const MINIMUM_PIPEWIRE_VERSION = RECORDER_MINIMUM.join(".");

function isAtLeast(version: number[], minimum: number[]): boolean {
	for (const [index, part] of minimum.entries()) {
		const actual = version[index] ?? 0;
		if (actual !== part) return actual > part;
	}
	return true;
}

async function readRecorderVersion(): Promise<number[] | null> {
	try {
		const { stdout } = await execFileAsync("pw-record", ["--version"], {
			timeout: PW_DUMP_TIMEOUT_MS,
		});
		const match = /Compiled with libpipewire (\d+)\.(\d+)\.(\d+)/.exec(stdout);
		return match ? match.slice(1).map(Number) : null;
	} catch {
		return null;
	}
}

/**
 * The arguments that make pw-record write raw samples to standard output, or
 * null when it is too old to use. `--raw` arrived in 1.3.81 and earlier
 * releases refuse it, though they already write raw samples to `-`. Before
 * 0.3.52 `-` was not a raw pipe and `--target` took a node id, so a serial
 * would record some other node.
 */
export async function recorderOutputArgs(): Promise<string[] | null> {
	const version = await readRecorderVersion();
	if (!version || isAtLeast(version, RECORDER_RAW_FLAG_SINCE))
		return ["--raw", "-"];
	if (isAtLeast(version, RECORDER_MINIMUM)) return ["-"];
	return null;
}

/** Whether the PipeWire CLI tools this helper shells out to are present. */
export async function checkPipeWireTools(
	searchPath = process.env.PATH ?? "",
): Promise<{
	ok: boolean;
	missing: string[];
}> {
	const required = ["pw-dump", "pw-record"];
	const present = await Promise.all(
		required.map((tool) => isOnSearchPath(tool, searchPath)),
	);
	const missing = required.filter((_, index) => !present[index]);
	return { ok: missing.length === 0, missing };
}
