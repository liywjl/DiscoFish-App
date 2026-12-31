import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	checkPipeWireTools,
	dumpAudioGraph,
	type PwObject,
	parseAppStreams,
	parseDefaultSinkName,
	parseSystemAudioTarget,
	SYSTEM_AUDIO_NAME,
	SYSTEM_AUDIO_TITLE,
	streamBelongsToApp,
} from "./pipewire";

function node(props: Record<string, unknown>): PwObject {
	return { type: "PipeWire:Interface:Node", info: { props } };
}

function sink(name: string, serial: number): PwObject {
	return node({
		"media.class": "Audio/Sink",
		"node.name": name,
		"object.serial": serial,
	});
}

function stream(props: Record<string, unknown>): PwObject {
	return node({ "media.class": "Stream/Output/Audio", ...props });
}

function metadata(value: unknown): PwObject {
	return {
		type: "PipeWire:Interface:Metadata",
		metadata: [{ key: "default.audio.sink", value }],
	};
}

describe("parseDefaultSinkName", () => {
	it("reads the object form emitted by current PipeWire", () => {
		expect(parseDefaultSinkName([metadata({ name: "alsa_out.hdmi" })])).toBe(
			"alsa_out.hdmi",
		);
	});

	it("reads the bare string form emitted by older servers", () => {
		expect(parseDefaultSinkName([metadata("alsa_out.analog")])).toBe(
			"alsa_out.analog",
		);
	});

	it("returns null when no default is set", () => {
		expect(parseDefaultSinkName([sink("alsa_out.analog", 57)])).toBeNull();
	});

	it("trims the sink name", () => {
		expect(parseDefaultSinkName([metadata("  alsa_out.usb  ")])).toBe(
			"alsa_out.usb",
		);
	});

	it("skips other keys and entries without a string or object value", () => {
		const objects: PwObject[] = [
			{
				type: "PipeWire:Interface:Metadata",
				metadata: [
					{ key: "default.audio.source", value: { name: "alsa_in.mic" } },
					{ key: "default.audio.sink", value: null },
					{ key: "default.audio.sink", value: 7 },
				],
			},
			{ type: "PipeWire:Interface:Node", metadata: [] },
			metadata({ name: "alsa_out.hdmi" }),
		];
		expect(parseDefaultSinkName(objects)).toBe("alsa_out.hdmi");
	});

	it("stops at the first string or object value even when it has no name", () => {
		expect(
			parseDefaultSinkName([metadata({}), metadata({ name: "later" })]),
		).toBeNull();
		expect(
			parseDefaultSinkName([metadata("  "), metadata("later")]),
		).toBeNull();
	});
});

describe("parseSystemAudioTarget", () => {
	it("prefers the default sink over other sinks", () => {
		const target = parseSystemAudioTarget([
			sink("alsa_out.hdmi", 71),
			sink("alsa_out.analog", 57),
			metadata({ name: "alsa_out.analog" }),
		]);
		expect(target).toEqual({
			serial: 57,
			appName: SYSTEM_AUDIO_NAME,
			title: SYSTEM_AUDIO_TITLE,
			pid: null,
			binary: null,
		});
	});

	it("falls back to the first sink when no default is set", () => {
		expect(parseSystemAudioTarget([sink("alsa_out.hdmi", 71)])?.serial).toBe(
			71,
		);
	});

	it("returns null when the graph has no sinks", () => {
		expect(parseSystemAudioTarget([stream({ "object.serial": 1 })])).toBeNull();
	});
});

describe("parseAppStreams", () => {
	it("takes the process from the client when an ALSA app's stream has none", () => {
		// As pw-dump shows a program playing through PipeWire's ALSA plugin.
		const client: PwObject = {
			id: 31,
			type: "PipeWire:Interface:Client",
			info: {
				props: {
					"application.name": "PipeWire ALSA [audacity]",
					"application.process.binary": "audacity",
					"application.process.id": 5150,
				},
			},
		};
		const alsaStream = stream({
			"application.name": "PipeWire ALSA [audacity]",
			"client.id": 31,
			"media.name": "ALSA Playback",
			"object.serial": 38,
		});
		const [target] = parseAppStreams([client, alsaStream]);
		const audacity = { name: "Audacity", binary: "audacity", pid: 5150 };
		expect(target).toMatchObject({ pid: 5150, binary: "audacity" });
		expect(streamBelongsToApp(target, audacity, () => false)).toBe(true);
	});

	it("takes a sandboxed client's pid from its connection, not its own report", () => {
		const flatpakClient: PwObject = {
			id: 40,
			type: "PipeWire:Interface:Client",
			info: {
				props: {
					"application.process.binary": "mpv",
					"application.process.id": 2,
					"pipewire.sec.pid": 7311,
				},
			},
		};
		const nativeStream = stream({ "client.id": 40, "object.serial": 41 });
		const [target] = parseAppStreams([flatpakClient, nativeStream]);
		expect(target.pid).toBe(7311);
	});

	it("marks a stream PipeWire has stopped, as a paused player's is", () => {
		const playing = stream({ "object.serial": 1, "application.name": "A" });
		const corked = stream({ "object.serial": 2, "application.name": "A" });
		playing.info = { ...playing.info, state: "running" };
		corked.info = { ...corked.info, state: "idle" };

		const targets = parseAppStreams([playing, corked]);

		expect(targets.map((t) => t.paused === true)).toEqual([false, true]);
	});

	it("lists playing apps and ignores sinks and capture streams", () => {
		const targets = parseAppStreams([
			sink("alsa_out.analog", 57),
			node({ "media.class": "Audio/Source", "object.serial": 58 }),
			node({ "media.class": "Stream/Input/Audio", "object.serial": 99 }),
			stream({
				"application.name": "Firefox",
				"media.name": "AudioStream",
				"application.process.id": 4242,
				"application.process.binary": "firefox",
				"object.serial": 250,
			}),
		]);
		expect(targets).toEqual([
			{
				serial: 250,
				appName: "Firefox",
				title: "AudioStream",
				pid: 4242,
				binary: "firefox",
			},
		]);
	});

	it("leaves the pid empty when the client reports none", () => {
		const targets = parseAppStreams([
			stream({ "application.name": "pw-play", "object.serial": 250 }),
		]);
		expect(targets[0].pid).toBeNull();
	});

	it("never yields an empty title, which the UI would drop", () => {
		const targets = parseAppStreams([
			stream({ "application.name": "mpv", "object.serial": 1 }),
			stream({
				"application.name": "vlc",
				"media.name": "   ",
				"object.serial": 2,
			}),
		]);
		expect(targets.map((t) => t.title)).toEqual(["mpv", "vlc"]);
	});

	it("falls back through name properties when application.name is absent", () => {
		const targets = parseAppStreams([
			stream({ "node.description": "Music Player", "object.serial": 1 }),
			stream({ "application.process.binary": "mpv", "object.serial": 2 }),
			stream({ "object.serial": 3 }),
		]);
		expect(targets.map((t) => t.appName)).toEqual([
			"Music Player",
			"mpv",
			"Unknown",
		]);
	});

	it("keeps distinct media names as-is so the UI labels differ", () => {
		const targets = parseAppStreams([
			stream({
				"application.name": "Firefox",
				"media.name": "AudioStream",
				"object.serial": 10,
			}),
			stream({
				"application.name": "Firefox",
				"media.name": "Playback",
				"object.serial": 11,
			}),
		]);
		expect(targets.map((t) => t.title)).toEqual(["AudioStream", "Playback"]);
	});

	it("disambiguates streams whose app name and title both collide", () => {
		const targets = parseAppStreams([
			stream({
				"application.name": "Chrome",
				"media.name": "Playback",
				"object.serial": 20,
			}),
			stream({
				"application.name": "Chrome",
				"media.name": "Playback",
				"object.serial": 21,
			}),
		]);
		// Identical "Chrome - Playback" labels would make the second row
		// unselectable, since the UI resolves a click by matching the label.
		expect(targets.map((t) => t.title)).toEqual([
			"Playback #20",
			"Playback #21",
		]);
	});

	it("skips nodes with a serial that cannot be a u32 stream id", () => {
		const targets = parseAppStreams([
			stream({ "application.name": "Bad", "object.serial": -1 }),
			stream({ "application.name": "Huge", "object.serial": 2 ** 32 }),
			stream({ "application.name": "Ok", "object.serial": 5 }),
		]);
		expect(targets.map((t) => t.serial)).toEqual([5]);
	});
});

describe("streamBelongsToApp", () => {
	const firefox = { name: "Firefox", binary: "firefox", pid: 9313 };
	const noDescendants = () => false;

	it("matches on the reported binary", () => {
		expect(
			streamBelongsToApp(
				{ appName: "AudioIPC Server", binary: "firefox", pid: 9999 },
				firefox,
				noDescendants,
			),
		).toBe(true);
	});

	it("does not match another app whose name merely starts with the binary", () => {
		const obs = { name: "OBS Studio", binary: "obs", pid: 1 };
		expect(
			streamBelongsToApp(
				{ appName: "Obsidian", binary: "obsidian", pid: 9 },
				obs,
				noDescendants,
			),
		).toBe(false);
	});

	it("matches a longer name that starts with the binary as a word", () => {
		expect(
			streamBelongsToApp(
				{ appName: "Firefox Web Browser", binary: null, pid: 9999 },
				firefox,
				noDescendants,
			),
		).toBe(true);
	});

	it("matches on the app name regardless of case and spacing", () => {
		expect(
			streamBelongsToApp(
				{ appName: "firefox", binary: null, pid: 9999 },
				firefox,
				noDescendants,
			),
		).toBe(true);
	});

	it("does not treat a stream's serial as a process id", () => {
		const [stream] = parseAppStreams([
			node({
				"media.class": "Stream/Output/Audio",
				"object.serial": 4242,
				"application.name": "Terminal thing",
			}),
		]);
		const app = { name: "Firefox", binary: "firefox", pid: 4242 };
		const isSameProcess = (pid: number, ancestor: number) => pid === ancestor;

		expect(streamBelongsToApp(stream, app, isSameProcess)).toBe(false);
	});

	it("matches a child process, which is where Firefox actually plays audio", () => {
		// Content process: different pid, and it may report neither name nor binary.
		const isChildOfFirefox = (pid: number, ancestor: number) =>
			pid === 9596 && ancestor === 9313;
		expect(
			streamBelongsToApp(
				{ appName: "Unknown", binary: null, pid: 9596 },
				firefox,
				isChildOfFirefox,
			),
		).toBe(true);
	});

	it("does not match an unrelated app", () => {
		expect(
			streamBelongsToApp(
				{ appName: "Spotify", binary: "spotify", pid: 4242 },
				firefox,
				noDescendants,
			),
		).toBe(false);
	});

	it("matches when the reported name is prefixed by the binary", () => {
		expect(
			streamBelongsToApp(
				{ appName: "Spotify Premium", binary: null, pid: 1 },
				{ name: "Spotify Music", binary: "spotify", pid: 500 },
				noDescendants,
			),
		).toBe(true);
	});
});

describe("checkPipeWireTools", () => {
	async function withToolDirectory(
		tools: Record<string, number>,
		run: (directory: string) => Promise<void>,
	) {
		const directory = await mkdtemp(path.join(tmpdir(), "discofish-tools-"));
		try {
			for (const [tool, mode] of Object.entries(tools)) {
				const file = path.join(directory, tool);
				await writeFile(file, "#!/bin/sh\n");
				await chmod(file, mode);
			}
			await run(directory);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	}

	it("finds the tools on the search path without shelling out to which", async () => {
		await withToolDirectory(
			{ "pw-dump": 0o755, "pw-record": 0o755 },
			async (directory) => {
				const searchPath = ["/nonexistent", directory].join(path.delimiter);
				expect(await checkPipeWireTools(searchPath)).toEqual({
					ok: true,
					missing: [],
				});
			},
		);
	});

	it("reports tools that are absent or not executable", async () => {
		await withToolDirectory({ "pw-dump": 0o644 }, async (directory) => {
			expect(await checkPipeWireTools(directory)).toEqual({
				ok: false,
				missing: ["pw-dump", "pw-record"],
			});
		});
	});
});

describe("dumpAudioGraph", () => {
	// glibc's printf writes the numeric locale's decimal point, and pw-dump only
	// turns a comma into a dot. Pashto (Afghanistan) uses U+066B.
	const fakePwDump = `#!/bin/sh
numeric=\${LC_ALL:-\${LC_NUMERIC:-$LANG}}
case "$numeric" in ps_AF*) point='٫' ;; *) point='.' ;; esac
cat <<EOF
[{"type":"PipeWire:Interface:Node","info":{"props":{"media.class":"Audio/Sink","node.name":"speakers","object.serial":40},"params":{"Props":[{"volume":1\${point}000000}]}}},
{"type":"PipeWire:Interface:Metadata","metadata":[{"key":"default.audio.sink","value":{"name":"speakers"}}]}]
EOF
`;
	let directory: string | undefined;

	afterEach(async () => {
		vi.unstubAllEnvs();
		if (directory) await rm(directory, { recursive: true, force: true });
	});

	it("reads the graph when the user's numbers use another decimal point", async () => {
		directory = await mkdtemp(path.join(tmpdir(), "discofish-tools-"));
		const tool = path.join(directory, "pw-dump");
		await writeFile(tool, fakePwDump);
		await chmod(tool, 0o755);
		vi.stubEnv("PATH", `${directory}${path.delimiter}/bin:/usr/bin`);
		vi.stubEnv("LANG", "en_US.UTF-8");
		vi.stubEnv("LC_NUMERIC", "ps_AF.UTF-8");
		vi.stubEnv("LC_ALL", undefined);

		const graph = await dumpAudioGraph();

		expect(graph.system?.serial).toBe(40);
	});
});
