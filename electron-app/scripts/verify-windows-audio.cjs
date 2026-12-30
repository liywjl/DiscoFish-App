const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright");

const projectPath = path.resolve(__dirname, "..");
const electronPath = require("electron");
const logPath = path.join(os.tmpdir(), "discofish-windows-audio.log");
function log(message) {
	console.log(message);
	fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`);
}

function writeTestTrack(file) {
	const sampleRate = 48_000;
	const seconds = 8;
	const samples = sampleRate * seconds;
	const dataBytes = samples * 2 * 2;
	const wav = Buffer.alloc(44 + dataBytes);
	wav.write("RIFF", 0);
	wav.writeUInt32LE(36 + dataBytes, 4);
	wav.write("WAVEfmt ", 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(2, 22);
	wav.writeUInt32LE(sampleRate, 24);
	wav.writeUInt32LE(sampleRate * 4, 28);
	wav.writeUInt16LE(4, 32);
	wav.writeUInt16LE(16, 34);
	wav.write("data", 36);
	wav.writeUInt32LE(dataBytes, 40);
	const notes = [261.63, 329.63, 392, 523.25];
	for (let index = 0; index < samples; index++) {
		const note = notes[Math.floor(index / sampleRate) % notes.length];
		const fade = Math.min(1, (index % sampleRate) / 400);
		const value = Math.round(
			Math.sin((index * Math.PI * 2 * note) / sampleRate) * 9000 * fade,
		);
		wav.writeInt16LE(value, 44 + index * 4);
		wav.writeInt16LE(value, 46 + index * 4);
	}
	fs.writeFileSync(file, wav);
}

async function main() {
	const track = path.join(
		os.tmpdir(),
		`discofish-windows-audio-${process.pid}.wav`,
	);
	writeTestTrack(track);
	fs.rmSync(logPath, { force: true });
	const vite = spawn(
		process.execPath,
		["node_modules/vite/bin/vite.js", "--host", "127.0.0.1"],
		{ cwd: projectPath, windowsHide: true, stdio: "ignore" },
	);
	for (let attempt = 0; attempt < 60; attempt++) {
		try {
			const response = await fetch("http://127.0.0.1:5173");
			if (response.ok) break;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
	}
	log(`Launching ${electronPath}`);
	const app = await electron.launch({
		executablePath: electronPath,
		args: [projectPath],
	});
	log("Electron connected");
	try {
		await new Promise((resolve) => setTimeout(resolve, 1_000));
		const windows = app.windows();
		for (const candidate of windows) {
			log(`Window: ${await candidate.title()} ${candidate.url()}`);
		}
		const page = windows.find(
			(candidate) =>
				candidate.url().startsWith("http://127.0.0.1:5173/") &&
				!candidate.url().startsWith("devtools://"),
		);
		assert(page, "DiscoFish host window did not open");
		page.on("console", (message) =>
			log(`Console ${message.type()}: ${message.text()}`),
		);
		page.on("pageerror", (error) => log(`Page error: ${error.message}`));
		log(`Window ready: ${page.url()}`);
		await page.waitForURL("**/host", { timeout: 15_000 });
		log("Selecting System Audio");
		await page.getByTestId("step-select-input").click();
		log("Input picker open");
		const diagnostics = await page.evaluate(async () => {
			const bridge = window.audioStreamer;
			const info = await bridge.systemInfo();
			const response = await fetch("/api/host/windows", {
				headers: { "x-control-token": bridge.controlToken },
			});
			return { info, status: response.status, body: await response.text() };
		});
		log(`Diagnostics: ${JSON.stringify(diagnostics)}`);
		const systemAudio = page.getByTestId("input-option").filter({
			hasText: "System Audio",
		});
		await systemAudio.click();
		log("System Audio clicked");
		await page.getByTestId("done-button").click();
		log("Playing generated test melody");
		const controlToken = await page.evaluate(
			() => window.audioStreamer.controlToken,
		);

		const player = spawn(
			"powershell.exe",
			[
				"-NoProfile",
				"-Command",
				`$player = New-Object System.Media.SoundPlayer '${track.replaceAll("'", "''")}'; $player.PlaySync()`,
			],
			{ windowsHide: true, stdio: "ignore" },
		);
		let peak = 0;
		let streamCount = 0;
		for (let attempt = 0; attempt < 30; attempt++) {
			const headers = { "x-control-token": controlToken };
			const [levels, streams] = await Promise.all([
				fetch("http://127.0.0.1:3456/api/host/audio-levels", { headers }).then(
					(response) => response.json(),
				),
				fetch("http://127.0.0.1:3456/api/host/streams", { headers }).then(
					(response) => response.json(),
				),
			]);
			peak = Math.max(
				peak,
				...Object.values(levels.streamLevels || {}).map(Number),
			);
			streamCount = streams.streams?.length || 0;
			if (peak > 5 && streamCount > 0) break;
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
		player.kill();
		assert(streamCount > 0, "System Audio did not register a stream");
		assert(peak > 5, `System Audio remained silent (peak meter ${peak})`);
		log(`Windows loopback passed: peak=${peak}, streams=${streamCount}`);
	} finally {
		vite.kill();
		try {
			execFileSync(
				"taskkill.exe",
				["/pid", String(app.process().pid), "/T", "/F"],
				{ stdio: "ignore", windowsHide: true },
			);
		} catch {
			app.process().kill();
		}
		fs.rmSync(track, { force: true });
	}
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
