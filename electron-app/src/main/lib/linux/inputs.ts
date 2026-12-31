import type { CapturableApp } from "../../../shared/recorder-messages";
import {
	decodeInput,
	encodeStreamId,
	MAX_STREAM_SERIAL,
	SYSTEM_AUDIO_ID,
} from "./input-ids";
import {
	type AudioTarget,
	dumpAppStreams,
	dumpAudioGraph,
	SYSTEM_AUDIO_NAME,
	SYSTEM_AUDIO_TITLE,
} from "./pipewire";
import { listRunningApps, type RunningApp } from "./running-apps";
import { loadStreamOwners } from "./stream-owners";

/** Title shown for an app entry; stable, since the UI matches inputs by label. */
const APP_AUDIO_TITLE = "Application stream";

export type CaptureTarget = {
	label: string;
	/** Set for app captures, which follow the app across its streams. */
	app: RunningApp | null;
	/** Set for stream captures, which are bound to this one serial. */
	boundSerial: number | null;
};

/**
 * The UI's input list: system audio, every running app, and individual
 * streams where they carry information the app row doesn't.
 *
 * Linux has no per-window audio — PipeWire scopes audio to a stream, and
 * nothing on a stream references a window. A stream is the nearest thing:
 * browsers open one per playing tab, so splitting by stream splits by tab.
 */
export async function listInputs(
	inputIdOf: (app: RunningApp) => number,
): Promise<CapturableApp[]> {
	const [apps, { system, streams }] = await Promise.all([
		listRunningApps(),
		dumpAudioGraph(),
	]);
	const ownerOf = await matchStreamsToApps(streams, apps);

	const systemRows = system
		? [inputRow(SYSTEM_AUDIO_ID, SYSTEM_AUDIO_NAME, SYSTEM_AUDIO_TITLE)]
		: [];
	const appRows = apps.map((app) =>
		inputRow(inputIdOf(app), app.name, APP_AUDIO_TITLE, app.icon),
	);
	const streamRows = streamsWorthListing(streams, ownerOf).map((stream) => {
		const owner = ownerOf.get(stream.serial);
		// Orphans, programs with no .desktop entry and no listed app above them,
		// have no app row, so this is their only way to appear.
		const appName = owner?.name ?? stream.appName;
		const id = encodeStreamId(stream.serial);
		return inputRow(id, appName, stream.title, owner?.icon);
	});

	return [...systemRows, ...appRows, ...streamRows];
}

function inputRow(
	id: number,
	appName: string,
	title: string,
	icon?: string,
): CapturableApp {
	return { id, appPid: id, appName, title, icon };
}

async function matchStreamsToApps(
	streams: AudioTarget[],
	apps: RunningApp[],
): Promise<Map<number, RunningApp>> {
	const belongsTo = await loadStreamOwners(streams);
	const ownerOf = new Map<number, RunningApp>();
	for (const stream of streams) {
		const owner = apps.find((app) => belongsTo(stream, app));
		if (owner) ownerOf.set(stream.serial, owner);
	}
	return ownerOf;
}

function streamsWorthListing(
	streams: AudioTarget[],
	ownerOf: Map<number, RunningApp>,
): AudioTarget[] {
	const streamsPerApp = new Map<number, number>();
	for (const { pid } of ownerOf.values()) {
		streamsPerApp.set(pid, (streamsPerApp.get(pid) ?? 0) + 1);
	}
	// With one stream, a per-stream row would just duplicate the app row.
	const repeatsItsAppRow = ({ serial }: AudioTarget) => {
		const owner = ownerOf.get(serial);
		return owner !== undefined && streamsPerApp.get(owner.pid) === 1;
	};
	return streams.filter(
		(stream) => stream.serial <= MAX_STREAM_SERIAL && !repeatsItsAppRow(stream),
	);
}

export async function findCaptureTarget(
	id: number,
	name: string,
): Promise<CaptureTarget> {
	const input = decodeInput(id);
	switch (input.kind) {
		case "system":
			return {
				label: `${SYSTEM_AUDIO_NAME} - ${SYSTEM_AUDIO_TITLE}`,
				app: null,
				boundSerial: null,
			};
		case "app":
			return findApp(input.pid, name);
		case "stream":
			return findStream(input.serial, name);
	}
}

async function findApp(pid: number, name: string): Promise<CaptureTarget> {
	const apps = await listRunningApps();
	// The list can still show a restarted app under its old pid.
	const app =
		apps.find((candidate) => candidate.pid === pid) ??
		apps.find((candidate) => candidate.name === name);
	if (!app) throw new Error(`${name} is no longer running.`);
	return {
		label: `${app.name} - ${APP_AUDIO_TITLE}`,
		app,
		boundSerial: null,
	};
}

// A stream row is bound to one stream, which only exists while it plays, so
// unlike an app it can't be armed ahead of time.
async function findStream(
	serial: number,
	name: string,
): Promise<CaptureTarget> {
	const streams = await dumpAppStreams();
	const stream = streams.find((candidate) => candidate.serial === serial);
	if (!stream) throw new Error(`${name} is no longer playing audio.`);
	return {
		label: `${name} - ${stream.title}`,
		app: null,
		boundSerial: serial,
	};
}
