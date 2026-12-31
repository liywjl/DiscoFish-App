// Requires internet: tests the actual mobile bridge against a desktop host on
// public HyperDHT. Same-machine transport coverage, not a cellular/audio-output test.
// Run: pnpm --filter ./electron-app run build:main && node electron-app/scripts/verify-p2p.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const WebSocket = require("ws");
const { createAudioServer } = require("../dist/main/server/audio-server");
const { P2PManager } = require("../dist/main/main/remote-access/p2p");
const {
	decodeTimelineAudioPacket,
} = require("../dist/main/shared/timeline-protocol");

async function verifyAudio(port) {
	const origin = `http://127.0.0.1:${port}`;
	const ws = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`, { origin });
	let timer;
	try {
		await new Promise((resolve, reject) => {
			let packets = 0;
			let nextFrame = 0;
			timer = setTimeout(() => reject(new Error("Audio timeout")), 20000);
			ws.on("error", reject);
			ws.on("close", () => {
				if (packets < 20) reject(new Error("Audio connection closed early"));
			});
			ws.on("open", () =>
				ws.send(
					JSON.stringify({
						type: "subscribe_debug_tone",
						frequencyHz: 440,
						gain: 0.1,
						durationMs: 3000,
					}),
				),
			);
			ws.on("message", (data, binary) => {
				if (!binary) return;
				try {
					const packet = decodeTimelineAudioPacket(data);
					assert.ok(packet);
					assert.equal(packet.metadata.sampleRate, 48000);
					assert.equal(packet.metadata.channels, 2);
					assert.equal(packet.metadata.firstFrameIndex, nextFrame);
					assert.equal(
						packet.audioData.byteLength,
						packet.metadata.frameCount * 2 * 4,
					);
					const samples = new Float32Array(packet.audioData);
					assert.ok(samples.every(Number.isFinite));
					assert.ok(samples.some((sample) => Math.abs(sample) > 0.01));
					nextFrame += packet.metadata.frameCount;
					if (++packets === 20) {
						console.log(
							`PASS: ${packets} continuous stereo PCM packets (${nextFrame} frames)`,
						);
						resolve();
					}
				} catch (error) {
					reject(error);
				}
			});
		});
	} finally {
		clearTimeout(timer);
		ws.terminate();
	}
}

async function main() {
	const { startBridge } = await import(
		pathToFileURL(
			path.resolve(__dirname, "../../mobile-app/backend/bridge.mjs"),
		)
	);
	const hostDir = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-p2p-check-"),
	);
	const server = createAudioServer({ port: 34567 });
	const host = new P2PManager({ serverPort: 34567, configDir: hostDir });
	let bridge;
	try {
		const status = await host.enableHost();
		console.log("PASS: host announced on public HyperDHT");
		bridge = await startBridge(status.host.pairingCode, { net });
		const response = await fetch(
			`http://127.0.0.1:${bridge.port}/api/host/info`,
			{
				headers: { Connection: "close" },
				signal: AbortSignal.timeout(25000),
			},
		);
		assert.equal(response.status, 403);
		assert.equal((await response.json()).error, "Forbidden");
		console.log("PASS: mobile bridge preserves the host API gate");
		await verifyAudio(bridge.port);
	} finally {
		// Destroy remote connections before waiting for the bridge's TCP server.
		await host.destroy();
		await bridge?.close();
		await server.close();
		fs.rmSync(hostDir, { recursive: true, force: true });
	}
	console.log("PASS: mobile P2P transport and cleanup");
}

const deadline = setTimeout(() => {
	console.error("FAIL: P2P check exceeded 90 seconds");
	process.exit(1);
}, 90000);
main()
	.then(() => clearTimeout(deadline))
	.catch((error) => {
		console.error("FAIL:", error);
		clearTimeout(deadline);
		process.exitCode = 1;
	});
