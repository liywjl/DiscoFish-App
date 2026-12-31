import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSupportReport } from "@discofish/protocol";
import { collectEvidence } from "./evidence.mjs";
import { runCommand } from "./process.mjs";
import { makeProfile } from "./profiles.mjs";
import { describeSupportReport } from "./support-reports.mjs";

test("reports failure, launch errors and deadlines without hanging", async (t) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-runner-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const options = {
		cwd: directory,
		logPath: path.join(directory, "command.log"),
		timeoutMs: 1000,
	};
	const failure = await runCommand(
		[process.execPath, "-e", 'console.error("fixture failed");process.exit(3)'],
		options,
	);
	assert.equal(failure.status, "failed");
	assert.equal(failure.exitCode, 3);
	assert.match(readFileSync(options.logPath, "utf8"), /fixture failed/);
	const missing = await runCommand(
		["discofish-command-does-not-exist"],
		options,
	);
	assert.equal(missing.status, "unavailable");
	const timeout = await runCommand(
		[process.execPath, "-e", "setInterval(()=>{},100)"],
		{ ...options, timeoutMs: 50 },
	);
	assert.equal(timeout.status, "timed-out");
});

test("bounds subprocess output and handles cancellation", async (t) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-output-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const options = {
		cwd: directory,
		logPath: path.join(directory, "output.log"),
		timeoutMs: 2000,
	};
	const result = await runCommand(
		[process.execPath, "-e", 'process.stdout.write("x".repeat(3*1024*1024))'],
		options,
	);
	assert.equal(result.truncated, true);
	assert.ok(readFileSync(options.logPath).length < 2 * 1024 * 1024 + 100);
	const controller = new AbortController();
	controller.abort();
	const cancelled = await runCommand(
		[process.execPath, "-e", "setInterval(()=>{},100)"],
		{ ...options, signal: controller.signal },
	);
	assert.equal(cancelled.status, "interrupted");
});

test("profiles keep builds before browser/capacity and use bounded local scenarios", () => {
	const full = makeProfile("full", { output: "test-results/fixture" });
	const names = full.map((check) => check.name);
	assert.ok(names.indexOf("build-main") < names.indexOf("browser-playback"));
	assert.ok(names.indexOf("browser-playback") < names.indexOf("capacity-p2p"));
	assert.ok(full.every((check) => check.timeoutMs > 0));
	assert.throws(() => makeProfile("unknown", { output: "." }));
});

test("a passing command with a failed assertion in its results counts as failed", (t) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-evidence-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	writeFileSync(
		path.join(directory, "desktop-results.json"),
		JSON.stringify({
			numPassedTests: 0,
			numFailedTests: 1,
			numPendingTests: 0,
			success: false,
			testResults: [
				{
					assertionResults: [
						{
							fullName: "fixture regression",
							status: "failed",
							failureMessages: ["what went wrong"],
						},
					],
				},
			],
		}),
	);
	const check = { name: "desktop-tests", status: "passed" };
	collectEvidence(check, directory);
	assert.equal(check.status, "failed");
	assert.equal(check.evidence.issues[0].message, "what went wrong");
});

test("capacity and browser failures retain explanations without treating expected failures as passes", async (t) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-evidence-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	writeFileSync(
		path.join(directory, "capacity-local.json"),
		JSON.stringify({
			passed: false,
			options: { clients: 2, duration: 12 },
			healthy: { timelineGaps: 3 },
			slow: {},
			host: { samples: [] },
			clients: [],
			failures: [],
			assertions: [
				{
					name: "Healthy delivery",
					passed: false,
					detail: "3 gaps; expected 0",
				},
			],
		}),
	);
	const capacity = { name: "capacity-local", status: "passed" };
	collectEvidence(capacity, directory);
	assert.equal(capacity.status, "failed");
	assert.deepEqual(capacity.evidence.failures, [
		"Healthy delivery: 3 gaps; expected 0",
	]);
	writeFileSync(
		path.join(directory, "browser-results.json"),
		JSON.stringify({
			stats: { unexpected: 0 },
			suites: [
				{
					title: "playback",
					specs: [
						{
							title: "known failure",
							tests: [
								{
									projectName: "webkit-desktop",
									status: "expected",
									results: [
										{ status: "failed", errors: [{ message: "known bug" }] },
									],
								},
							],
						},
					],
				},
			],
		}),
	);
	const browser = { name: "browser-playback", status: "passed" };
	collectEvidence(browser, directory);
	assert.equal(browser.evidence.cases[0].status, "expected failed");
});

test("a support report without evidence is not read as a pass", () => {
	const description = describeSupportReport(
		createSupportReport([{ role: "host", availability: "unavailable" }]),
	);
	assert.match(description, /host evidence unavailable/);
});

test("the importer rejects archives and large files", (t) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-import-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const filename = path.join(directory, "archive.zip");
	const importFile = () =>
		execFileSync(
			process.execPath,
			["scripts/import-support-reports.mjs", filename],
			{ stdio: "pipe" },
		);
	writeFileSync(filename, "PK\u0003\u0004archive");
	assert.throws(importFile);
	writeFileSync(filename, "x".repeat(256 * 1024 + 1));
	assert.throws(importFile, /256 KiB/);
});

test("a support report surfaces a reported playback denial", () => {
	const report = createSupportReport(
		[
			{
				role: "listener",
				availability: "available",
				snapshot: {
					schemaVersion: 1,
					capacity: 256,
					elapsedMs: 100,
					evicted: 0,
					suppressed: 0,
					counts: { "output.play-failed": 1 },
					events: [
						{
							sequence: 1,
							elapsedMs: 50,
							name: "output.play-failed",
							values: { reason: 1 },
						},
					],
				},
				environment: { platform: "ios" },
			},
		],
		"no-audio",
	);
	const description = describeSupportReport(report);
	assert.match(description, /rejected playback/);
	assert.match(description, /on ios unknown/);
});
