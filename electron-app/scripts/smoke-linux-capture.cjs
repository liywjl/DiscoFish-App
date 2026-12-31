const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("ws");

const directory = path.resolve(__dirname, "..");
const configuration = `
context.properties = { core.daemon = true core.name = pipewire-0 default.clock.rate = 48000 }
context.spa-libs = { support.* = support/libspa-support audio.convert.* = audioconvert/libspa-audioconvert }
context.modules = [
  { name = libpipewire-module-protocol-native }
  { name = libpipewire-module-access args = { access.force = unrestricted } }
  { name = libpipewire-module-metadata }
  { name = libpipewire-module-spa-node-factory }
  { name = libpipewire-module-client-node }
  { name = libpipewire-module-adapter }
  { name = libpipewire-module-link-factory }
]
context.objects = [
  { factory = spa-node-factory args = { factory.name = support.node.driver node.name = Dummy-Driver node.group = pipewire.dummy priority.driver = 200000 } }
]
`;
const clientConfiguration = `
context.properties = { log.level = 0 }
context.spa-libs = { support.* = support/libspa-support audio.convert.* = audioconvert/libspa-audioconvert }
context.modules = [
  { name = libpipewire-module-protocol-native }
  { name = libpipewire-module-client-node }
  { name = libpipewire-module-adapter }
  { name = libpipewire-module-metadata }
]
`;

async function stop(child) {
	if (!child || child.exitCode !== null || child.signalCode !== null) return;
	child.kill("SIGTERM");
	await Promise.race([once(child, "exit"), delay(1000)]);
	if (child.exitCode === null && child.signalCode === null) {
		child.kill("SIGKILL");
		await once(child, "exit");
	}
}

async function worker() {
	assert.equal(
		process.env.DISCOFISH_CAPTURE_FIXTURE,
		process.env.XDG_RUNTIME_DIR,
		"Run the script without --worker to isolate PipeWire.",
	);
	assert(process.env.XDG_RUNTIME_DIR?.includes("discofish-native-pipewire-"));
	const { startCliHost } = require("../dist/main/main/cli/cli-host");
	const { parseCliOptions } = require("../dist/main/main/cli/cli-options");
	const {
		SYSTEM_AUDIO_ID,
	} = require("../dist/main/main/recorders/linux/input-ids");
	const {
		decodeTimelineAudioPacket,
	} = require("../dist/main/shared/timeline-protocol");
	const controller = new AbortController();
	const onSignal = () => controller.abort();
	process.on("SIGINT", onSignal);
	process.on("SIGTERM", onSignal);
	const children = [];
	let session;
	let listener;
	let toneTimer;
	const channelId = "cli";
	let diagnostics = "";
	function launch(command, args, stdin = "ignore") {
		const child = spawn(command, args, { stdio: [stdin, "ignore", "pipe"] });
		children.push(child);
		child.stderr.on("data", (data) => {
			diagnostics = `${diagnostics}${data}`.slice(-8000);
		});
		child.on("error", () => controller.abort());
		return child;
	}
	function run(command, args) {
		return execFileSync(command, args, { encoding: "utf8", timeout: 3000 });
	}
	function graph() {
		return JSON.parse(run("pw-dump", []));
	}
	async function waitFor(predicate, message, milliseconds = 10000) {
		const deadline = Date.now() + milliseconds;
		while (Date.now() < deadline) {
			controller.signal.throwIfAborted();
			const result = predicate();
			if (result) return result;
			await delay(100);
		}
		throw new Error(`${message}\n${diagnostics}`);
	}
	function findNode(name) {
		return graph().find(
			(object) =>
				object.type === "PipeWire:Interface:Node" &&
				object.info?.props["node.name"] === name,
		);
	}
	function configurePorts(id, direction) {
		run("pw-cli", [
			"set-param",
			String(id),
			"PortConfig",
			`{ direction = ${direction} mode = dsp format = { mediaType = audio mediaSubtype = raw format = F32LE rate = 48000 channels = 2 position = [ FL FR ] } }`,
		]);
	}
	async function link(output, input) {
		await waitFor(() => {
			const ports = graph().filter(
				(object) => object.type === "PipeWire:Interface:Port",
			);
			const aliases = new Set(
				ports.map((object) => object.info?.props["port.alias"]),
			);
			return aliases.has(output) && aliases.has(input);
		}, `Missing ports ${output} / ${input}`);
		run("pw-link", [output, input]);
	}
	try {
		launch("pipewire", [
			"--config",
			path.join(process.env.XDG_RUNTIME_DIR, "test.conf"),
		]);
		await waitFor(
			() => fs.existsSync(path.join(process.env.XDG_RUNTIME_DIR, "pipewire-0")),
			"Private PipeWire server did not start",
		);
		const graphOwner = launch("pw-cli", [], "pipe");
		graphOwner.stdin.write(
			"create-node adapter { factory.name = support.null-audio-sink node.name = discofish-test-sink media.class = Audio/Sink audio.position = [ FL FR ] object.linger = false adapter.auto-port-config = { mode = dsp monitor = true position = preserve } }\n",
		);
		await waitFor(
			() => findNode("discofish-test-sink"),
			"Private null sink did not appear",
		);
		const initialGraph = graph();
		assert(
			!initialGraph.some(
				(object) => object.type === "PipeWire:Interface:Device",
			),
			"The isolated graph must not contain hardware devices",
		);
		const initialNodes = initialGraph.filter(
			(object) => object.type === "PipeWire:Interface:Node",
		);
		assert(
			initialNodes.every((object) =>
				["Dummy-Driver", "discofish-test-sink"].includes(
					object.info?.props["node.name"],
				),
			),
			"The isolated graph contains an unexpected node",
		);
		const player = launch(
			"pw-play",
			[
				"--raw",
				"--format",
				"f32",
				"--rate",
				"48000",
				"--channels",
				"2",
				"--target",
				"discofish-test-sink",
				"--properties",
				"{ node.name = discofish-test-player node.dont-fallback = true }",
				"-",
			],
			"pipe",
		);
		player.stdin.on("error", () => controller.abort());
		const tone = Buffer.alloc(960 * 2 * 4);
		const silence = Buffer.alloc(tone.length);
		for (let frame = 0; frame < 960; frame++) {
			const sample = 0.2 * Math.sin((2 * Math.PI * 400 * frame) / 48000);
			tone.writeFloatLE(sample, frame * 8);
			tone.writeFloatLE(sample, frame * 8 + 4);
		}
		let playing = true;
		toneTimer = setInterval(() => {
			if (player.stdin.writableLength < tone.length * 10)
				player.stdin.write(playing ? tone : silence);
		}, 20);
		const playerNode = await waitFor(
			() => findNode("discofish-test-player"),
			"Private player did not appear",
		);
		configurePorts(playerNode.id, "Output");
		await link(
			"discofish-test-player:output_FL",
			"discofish-test-sink:playback_FL",
		);
		await link(
			"discofish-test-player:output_FR",
			"discofish-test-sink:playback_FR",
		);
		const finder = net.createServer();
		finder.listen(0, "127.0.0.1");
		await once(finder, "listening");
		const port = finder.address().port;
		await new Promise((resolve) => finder.close(resolve));
		session = await startCliHost(
			parseCliOptions([
				"--source",
				String(SYSTEM_AUDIO_ID),
				"--port",
				String(port),
			]),
			{
				appDirectory: process.env.XDG_RUNTIME_DIR,
				signal: controller.signal,
				onError: (message) => {
					diagnostics += message;
					controller.abort();
				},
			},
		);
		const recorder = await waitFor(
			() => findNode("pw-record"),
			"Production recorder did not appear",
		);
		configurePorts(recorder.id, "Input");
		await link("discofish-test-sink:monitor_FL", "pw-record:input_FL");
		await link("discofish-test-sink:monitor_FR", "pw-record:input_FR");
		let packets = 0;
		let peak = 0;
		let quietPackets = 0;
		listener = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
		listener.on("error", () => controller.abort());
		listener.on("message", (data, binary) => {
			if (!binary) return;
			try {
				const packet = decodeTimelineAudioPacket(data);
				assert(packet, "Expected a timeline audio packet");
				assert.equal(packet.metadata.sampleRate, 48000);
				assert.equal(packet.metadata.channels, 2);
				assert.equal(packet.metadata.timelineId, channelId);
				const samples = new Float32Array(packet.audioData);
				let packetPeak = 0;
				for (const sample of samples) {
					assert(Number.isFinite(sample));
					packetPeak = Math.max(packetPeak, Math.abs(sample));
				}
				packets++;
				peak = Math.max(peak, packetPeak);
				quietPackets = packetPeak < 0.0001 ? quietPackets + 1 : 0;
			} catch (error) {
				controller.abort(error);
			}
		});
		await once(listener, "open");
		listener.send(
			JSON.stringify({
				type: "subscribe",
				channelId,
				codecs: ["pcm"],
			}),
		);
		await waitFor(
			() => packets >= 10 && peak > 0.05,
			"Real PipeWire capture produced no tone",
		);
		playing = false;
		await waitFor(
			() => quietPackets >= 10,
			"Synthetic tone did not become silent",
		);
		peak = 0;
		playing = true;
		await waitFor(() => peak > 0.05, "Synthetic tone did not resume");
		console.log(
			`Linux capture passed (CLI / PCM): ${packets} packets, peak ${peak.toFixed(3)}, silence/resume verified in isolated PipeWire.`,
		);
	} finally {
		clearInterval(toneTimer);
		listener?.terminate();
		try {
			await session?.close();
		} finally {
			for (const child of children.reverse()) await stop(child);
			process.removeListener("SIGINT", onSignal);
			process.removeListener("SIGTERM", onSignal);
		}
	}
}

async function main() {
	if (process.platform !== "linux")
		throw new Error("Native PipeWire capture verification requires Linux.");
	if (process.argv.includes("--worker")) return worker();
	for (const command of [
		"pipewire",
		"pw-cli",
		"pw-dump",
		"pw-play",
		"pw-record",
		"pw-link",
	])
		execFileSync(command, ["--version"], { stdio: "ignore" });
	execFileSync(
		process.execPath,
		[require.resolve("typescript/bin/tsc"), "-p", "tsconfig.main.json"],
		{ cwd: directory, stdio: "inherit" },
	);
	const fixture = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-native-pipewire-"),
	);
	fs.writeFileSync(path.join(fixture, "test.conf"), configuration);
	fs.writeFileSync(path.join(fixture, "client.conf"), clientConfiguration);
	fs.mkdirSync(path.join(fixture, ".vite/renderer/main_window"), {
		recursive: true,
	});
	fs.writeFileSync(
		path.join(fixture, ".vite/renderer/main_window/index.html"),
		"<html>Native capture verification</html>",
	);
	const child = spawn(process.execPath, [__filename, "--worker"], {
		stdio: "inherit",
		env: {
			...process.env,
			XDG_RUNTIME_DIR: fixture,
			PIPEWIRE_RUNTIME_DIR: fixture,
			PIPEWIRE_REMOTE: "pipewire-0",
			PIPEWIRE_CONFIG_DIR: fixture,
			DISCOFISH_CAPTURE_FIXTURE: fixture,
		},
	});
	const onSignal = () => child.kill("SIGTERM");
	process.on("SIGINT", onSignal);
	process.on("SIGTERM", onSignal);
	try {
		const [code] = await once(child, "exit");
		process.exitCode = code ?? 1;
	} finally {
		await stop(child);
		process.removeListener("SIGINT", onSignal);
		process.removeListener("SIGTERM", onSignal);
		fs.rmSync(fixture, { recursive: true, force: true });
	}
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
