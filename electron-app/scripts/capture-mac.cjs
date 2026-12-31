// Real ScreenCaptureKit audio test. Requires an interactive macOS session and
// Screen Recording permission; intentionally separate from unattended CI.
const { chromium } = require("playwright");
const { WebSocketServer } = require("ws");
const { spawn } = require("node:child_process");
const path = require("node:path");

async function playTone(page) {
	await page.setContent(
		"<h1>DiscoFish Intel audio capture test</h1><p>Playing a quiet 440 Hz test tone.</p>",
	);
	const state = await page.evaluate(async () => {
		const context = new AudioContext();
		await context.resume();
		const oscillator = context.createOscillator();
		const gain = context.createGain();
		gain.gain.value = 0.03;
		oscillator.frequency.value = 440;
		oscillator.connect(gain).connect(context.destination);
		oscillator.start();
		window.testAudio = context;
		return context.state;
	});
	if (state !== "running") throw new Error(`Tone audio context is ${state}`);
}

function packetPeak(data) {
	let peak = 0;
	for (let i = 8; i + 4 <= data.length; i += 4)
		peak = Math.max(peak, Math.abs(data.readFloatLE(i)));
	return peak;
}

function startToneCapture(socket, windows, tonePid) {
	const toneWindow = windows.find((window) => window.ownerPID === tonePid);
	if (!toneWindow)
		throw new Error(
			"The controlled tone source is not in ScreenCaptureKit's window list",
		);
	console.log("Tone source found; requesting capture");
	const { icon: _icon, ...source } = toneWindow;
	socket.send(
		JSON.stringify({
			type: "start_capture",
			requestId: "start",
			source: { kind: "window", ...source },
		}),
	);
}

function readAnswer(socket, message, tonePid) {
	if (message.error) throw new Error(message.error);
	if (message.requestId === "list")
		startToneCapture(socket, message.windows, tonePid);
}

function spawnHelper(port) {
	const app =
		process.argv[2] || `out/DiscoFish-darwin-${process.arch}/DiscoFish.app`;
	const helper = spawn(
		path.resolve(app, "Contents/Resources/AudioCapture"),
		[],
		{
			env: {
				...process.env,
				NSUnbufferedIO: "YES",
				AUDIO_STREAMER_SERVER: `ws://127.0.0.1:${port}/api/audio-input`,
			},
			stdio: ["ignore", "pipe", "pipe"],
		},
	);
	helper.stdout.on("data", (data) => process.stdout.write(data));
	helper.stderr.on("data", (data) => process.stderr.write(data));
	return helper;
}

async function main() {
	let source, browser, helper, wss, timer;
	try {
		source = await chromium.launchServer({
			headless: false,
			args: ["--autoplay-policy=no-user-gesture-required"],
		});
		browser = await chromium.connect(source.wsEndpoint());
		await playTone(await browser.newPage());
		const tonePid = source.process().pid;
		wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
		await new Promise((resolve) => wss.once("listening", resolve));
		let packets = 0,
			peak = 0;
		const captured = new Promise((resolve, reject) => {
			timer = setTimeout(
				() =>
					reject(
						new Error(
							`Capture timed out: ${packets} packets, peak ${peak}. Check macOS recording permissions.`,
						),
					),
				30_000,
			);
			wss.on("connection", (socket) => {
				socket.on("message", (data, binary) => {
					if (!binary) {
						try {
							readAnswer(socket, JSON.parse(data.toString()), tonePid);
						} catch (error) {
							reject(error);
						}
						return;
					}
					packets++;
					peak = Math.max(peak, packetPeak(data));
					if (packets >= 20 && peak > 0.001) resolve();
				});
				socket.send(
					JSON.stringify({ type: "list_windows", requestId: "list" }),
				);
			});
			helper = spawnHelper(wss.address().port);
			helper.on("error", reject);
			helper.on("exit", (code) => reject(new Error(`Helper exited: ${code}`)));
		});
		await captured;
		console.log(
			`PASS: received ${packets} native PCM packets, peak ${peak.toFixed(4)}`,
		);
	} finally {
		clearTimeout(timer);
		helper?.kill("SIGKILL");
		for (const socket of wss?.clients || []) socket.terminate();
		wss?.close();
		await browser?.close();
		await source?.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
