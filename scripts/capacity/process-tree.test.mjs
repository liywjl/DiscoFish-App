import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { processTreeUsage } from "./process-tree.mjs";

test("process-tree accounting includes a busy resident child", {
	skip: process.platform !== "linux",
	timeout: 10000,
}, async (t) => {
	const child = spawn(
		process.execPath,
		[
			"-e",
			`
		const memory = Buffer.alloc(32 * 1024 * 1024, 1);
		console.log('ready');
		process.stdin.once('data', () => {
			const end = Date.now() + 150;
			while (Date.now() < end) Math.sqrt(Math.random());
			console.log(memory.length);
		});
		setInterval(() => {}, 1000);
	`,
		],
		{ stdio: ["pipe", "pipe", "inherit"] },
	);
	t.after(() => child.kill());
	await once(child.stdout, "data");
	const before = processTreeUsage();
	const resident = processTreeUsage(child.pid);
	assert.ok(resident.rssBytes > 32 * 1024 * 1024);
	assert.ok(before.rssBytes >= resident.rssBytes);
	assert.ok(before.processes >= 2);
	const busy = once(child.stdout, "data");
	child.stdin.write("go");
	await busy;
	assert.ok(
		processTreeUsage().cpuMicroseconds - before.cpuMicroseconds >= 80000,
	);
});
