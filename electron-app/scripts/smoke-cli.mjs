import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import console from "node:console";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import WebSocket from "ws";

if (process.platform !== "linux") {
	console.log(
		"CLI process smoke test uses Linux capture fixtures; skipped on this platform.",
	);
	process.exit(0);
}

const require = createRequire(import.meta.url);
const directory = fileURLToPath(new URL("..", import.meta.url));
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-cli-smoke-"));
const graph = [
	{
		type: "PipeWire:Interface:Node",
		info: {
			props: {
				"object.serial": 1001,
				"media.class": "Audio/Sink",
				"node.name": "discofish-test",
			},
		},
	},
];
fs.writeFileSync(
	path.join(fixture, "pw-dump"),
	`#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify(graph))});\n`,
	{ mode: 0o755 },
);
fs.writeFileSync(
	path.join(fixture, "pw-record"),
	`#!/usr/bin/env node
const frame = Buffer.alloc(960 * 2 * 4);
for (let i = 0; i < 1920; i++) frame.writeFloatLE(0.1, i * 4);
setInterval(() => process.stdout.write(frame), 20);
process.on('SIGTERM', () => process.exit(0));
`,
	{ mode: 0o755 },
);
const env = {
	...process.env,
	PATH: `${fixture}${path.delimiter}${process.env.PATH}`,
};
let host;
let listener;

async function within(promise, message, milliseconds = 15000) {
	let timer;
	try {
		return await Promise.race([
			promise,
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(message)), milliseconds);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

function command(script, args) {
	const child = spawn(process.execPath, [script, ...args], {
		cwd: directory,
		env,
		stdio: ["ignore", "pipe", "pipe"],
	});
	let output = "";
	child.stdout.on("data", (data) => {
		output += data.toString();
	});
	child.stderr.on("data", (data) => {
		output += data.toString();
	});
	return { child, exited: once(child, "exit"), output: () => output };
}

async function awaitHosting(run) {
	await within(
		(async () => {
			while (!run.output().includes("Press Ctrl+C to stop.")) {
				if (run.child.exitCode !== null || run.child.signalCode !== null)
					throw new Error(
						`CLI exited before hosting (status ${run.child.exitCode}).`,
					);
				await delay(50);
			}
		})(),
		"CLI hosting timed out.",
	);
	assert.doesNotMatch(run.output(), /token=[0-9a-f]{64}/i);
}

try {
	const reservation = net.createServer();
	reservation.listen(0, "127.0.0.1");
	await once(reservation, "listening");
	const port = reservation.address().port;
	await new Promise((resolve) => reservation.close(resolve));
	const listing = command("scripts/run-host.mjs", [
		"--list-inputs",
		"--port",
		String(port),
	]);
	assert.equal(
		(await within(listing.exited, "Input listing did not exit."))[0],
		0,
	);
	assert.match(listing.output(), /4294967295\s+System Audio/);

	host = command("scripts/run-host.mjs", [
		"--source",
		"4294967295",
		"--name",
		"CLI smoke",
		"--port",
		String(port),
	]);
	await awaitHosting(host);
	assert.equal(
		(await globalThis.fetch(`http://127.0.0.1:${port}/`)).status,
		200,
	);
	assert.equal(
		(await globalThis.fetch(`http://127.0.0.1:${port}/api/host/channels`))
			.status,
		403,
	);
	listener = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	await within(once(listener, "open"), "Listener did not connect.");
	const audio = new Promise((resolve) => {
		listener.on("message", (data, binary) => {
			if (binary) resolve(data);
		});
	});
	listener.send(JSON.stringify({ type: "subscribe", channelId: "cli" }));
	const packet = await within(
		audio,
		"No synthetic audio reached the listener.",
	);
	const {
		decodeTimelineAudioPacket,
	} = require("../dist/main/shared/timeline-protocol.js");
	const decoded = decodeTimelineAudioPacket(packet);
	assert.equal(decoded.metadata.timelineId, "cli");
	assert.equal(decoded.metadata.frameCount, 960);
	assert.equal(new Float32Array(decoded.audioData)[0].toFixed(1), "0.1");

	host.child.kill("SIGINT");
	assert.equal(
		(await within(host.exited, "Launcher did not forward SIGINT."))[0],
		0,
	);
	await assert.rejects(globalThis.fetch(`http://127.0.0.1:${port}/`));
	host = command("dist/main/main/cli.js", [
		"--source",
		"4294967295",
		"--port",
		String(port),
	]);
	await awaitHosting(host);
	host.child.kill("SIGTERM");
	assert.equal(
		(await within(host.exited, "CLI did not stop on SIGTERM."))[0],
		0,
	);
	console.log(
		"CLI smoke passed: listing, built listener, synthetic PCM, host protection, SIGINT, same-port restart and SIGTERM.",
	);
} finally {
	listener?.terminate();
	if (host && host.child.exitCode === null) {
		host.child.kill("SIGTERM");
		await within(host.exited, "CLI cleanup timed out.").catch(() =>
			host.child.kill("SIGKILL"),
		);
	}
	fs.rmSync(fixture, { recursive: true, force: true });
}
