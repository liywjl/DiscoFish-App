// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { SwiftHelperManager } from "./swift-recorder";

function isAlive(pid: number) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

const started: number[] = [];

afterEach(() => {
	for (const pid of started.splice(0).filter(isAlive))
		process.kill(pid, "SIGKILL");
});

describe("SwiftHelperManager restart backoff", () => {
	it("leaves one helper, and none after stop, when woken during backoff", async () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "swift-helper-"));
		const pidFile = path.join(directory, "pids");
		const helperPath = path.join(directory, "helper");
		fs.writeFileSync(
			helperPath,
			`#!/bin/sh\necho $$ >>"${pidFile}"\n[ "$(wc -l <"${pidFile}")" -eq 1 ] && exit 1\nexec sleep 30\n`,
			{ mode: 0o755 },
		);
		const manager = new SwiftHelperManager({
			serverPort: 1,
			controlToken: "token",
			helperPath,
		});

		manager.start();
		await new Promise((resolve) => manager.once("restarting", resolve));
		manager.start();
		await delay(1200);
		const readPids = () =>
			fs.readFileSync(pidFile, "utf8").trim().split("\n").map(Number);
		started.push(...readPids());
		const aliveWhileRunning = readPids().filter(isAlive);
		manager.stop();
		await delay(200);

		expect(aliveWhileRunning).toHaveLength(1);
		expect(readPids().filter(isAlive)).toEqual([]);
	}, 10000);
});
