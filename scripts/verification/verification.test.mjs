import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { analyzeReport, localModelUrl } from "./analysis.mjs";
import { runCommand } from "./process.mjs";
import { makeProfile } from "./profiles.mjs";
import { renderReport } from "./report.mjs";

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

test("rejects remote inference and redirects; sends bounded summaries only", async () => {
	for (const endpoint of [
		"https://example.com/v1/chat/completions",
		"http://localhost/v1/chat/completions",
		"http://127.0.0.1.evil/v1/chat/completions",
		"http://user:secret@127.0.0.1/v1/chat/completions",
	]) {
		assert.throws(() => localModelUrl(endpoint));
	}
	let request;
	const analysis = await analyzeReport(
		{ checks: [{ name: "fixture", status: "failed" }] },
		{
			endpoint: "http://127.0.0.1:8080/v1/chat/completions",
			model: "local-fixture",
			fetchImpl: async (_url, options) => {
				request = options;
				return new Response(
					JSON.stringify({
						choices: [{ message: { content: "Inspect fixture" } }],
					}),
				);
			},
		},
	);
	assert.equal(request.redirect, "error");
	assert.equal(JSON.parse(request.body).max_tokens, 1200);
	assert.equal(analysis, "Inspect fixture");
	await assert.rejects(
		analyzeReport(
			{ data: "x".repeat(65536) },
			{ endpoint: "http://127.0.0.1/v1/chat/completions", model: "local" },
		),
		/64 KiB/,
	);
});

test("dashboard escapes evidence and includes explicit scope limits", () => {
	const html = renderReport({
		status: "failed",
		profile: "quick",
		seed: 42,
		environment: { platform: "linux", arch: "x64" },
		revision: "<script>bad()</script>",
		startedAt: "now",
		reproduce: "pnpm verify:local",
		coverageGaps: ["No physical phones"],
		checks: [
			{
				name: "<img onerror=bad()>",
				status: "failed",
				scope: "synthetic",
				command: ["node", "fixture"],
			},
		],
	});
	assert.ok(!html.includes("<img onerror"));
	assert.ok(html.includes("&lt;script&gt;"));
	assert.ok(html.includes("No physical phones"));
});

test("profiles keep builds before browser/capacity and use bounded local scenarios", () => {
	const full = makeProfile("full", { output: "test-results/fixture" });
	const names = full.map((check) => check.name);
	assert.ok(names.indexOf("build-main") < names.indexOf("browser-playback"));
	assert.ok(names.indexOf("browser-playback") < names.indexOf("capacity-p2p"));
	assert.ok(full.every((check) => check.timeoutMs > 0));
	assert.throws(() => makeProfile("unknown", { output: "." }));
});

test("dashboard distinguishes unknown measurements, failures and deliberate skipped coverage", async () => {
	const { dashboardFixture } = await import("./dashboard-fixture.mjs");
	const { findingsFor, coverageFor, bucketSamples } = await import(
		"./dashboard-model.mjs"
	);
	const report = dashboardFixture();
	const findings = findingsFor(report);
	assert.equal(
		findings.filter((finding) => finding.severity === "failure").length,
		2,
	);
	assert.equal(findings.at(-1).severity, "gap");
	const coverage = coverageFor(report);
	assert.equal(
		coverage.find((row) => row.name === "WebKit playback").status,
		"failed",
	);
	assert.equal(
		coverage.find((row) => row.name === "Firefox playback").status,
		"not run",
	);
	assert.equal(
		coverage.find((row) => row.name === "Host & audio logic").status,
		"partial",
	);
	const html = renderReport(report);
	assert.match(html, /DESIGN FIXTURE/);
	assert.match(html, /No assertion|No scheduled audio buffer/);
	assert.match(html, /not run/);
	const samples = Array.from({ length: 500 }, (_, index) => ({
		elapsedSeconds: index,
		cpu: index === 251 ? 100 : 1,
	}));
	const points = bucketSamples(samples, "cpu");
	assert.ok(points.length <= 120);
	assert.equal(Math.max(...points.map((point) => point.value)), 100);
	assert.deepEqual(bucketSamples([{ elapsedSeconds: 0 }], "missing"), []);
});

test("report refresh preserves original results and analysis excludes raw messages and timelines", async (t) => {
	const { writeFileSync } = await import("node:fs");
	const { collectEvidence, refreshEvidence, analysisSummary } = await import(
		"./evidence.mjs"
	);
	const { artifactLink } = await import("./report.mjs");
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-report-"));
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
							failureMessages: ["sensitive error context"],
						},
					],
				},
			],
		}),
	);
	const check = { name: "desktop-tests", status: "passed" };
	collectEvidence(check, directory);
	assert.equal(check.status, "failed");
	assert.equal(check.evidence.issues[0].message, "sensitive error context");
	const report = { checks: [check] };
	assert.ok(
		!JSON.stringify(analysisSummary(report)).includes(
			"sensitive error context",
		),
	);
	rmSync(path.join(directory, "desktop-results.json"));
	const refreshed = refreshEvidence(directory, report);
	assert.equal(refreshed.checks[0].status, "failed");
	assert.ok(refreshed.checks[0].evidenceWarning);
	assert.equal(check.evidenceWarning, undefined);
	for (const unsafe of [
		"javascript:alert(1)",
		"https://example.com",
		"../secret",
		"/secret",
		'bad" onclick="bad',
	])
		assert.equal(artifactLink(unsafe), "");
	assert.match(
		artifactLink("browser-report/index.html"),
		/href="browser-report\/index.html"/,
	);
});

test("capacity and browser failures retain explanations without treating expected failures as passes", async (t) => {
	const { writeFileSync } = await import("node:fs");
	const { collectEvidence } = await import("./evidence.mjs");
	const { coverageFor, findingsFor } = await import("./dashboard-model.mjs");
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
	assert.equal(
		findingsFor({ checks: [capacity] })[0].title,
		"Healthy delivery: 3 gaps; expected 0",
	);
	assert.equal(
		coverageFor({ checks: [capacity] }).find(
			(row) => row.name === "Load & recovery",
		).status,
		"failed",
	);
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
	assert.equal(
		coverageFor({ checks: [browser] }).find(
			(row) => row.name === "WebKit playback",
		).status,
		"partial",
	);
	assert.equal(findingsFor({ checks: [browser] })[0].severity, "gap");
});

test("support reports stay untrusted observations and reject archives or large files before import", async (t) => {
	const { createSupportReport } = await import("@discofish/protocol");
	const { renderSupportDashboard, supportObservations } = await import(
		"./support-reports.mjs"
	);
	const { writeFileSync } = await import("node:fs");
	const { execFileSync } = await import("node:child_process");
	const report = createSupportReport([
		{ role: "host", availability: "unavailable" },
	]);
	const html = renderSupportDashboard([report]);
	assert.match(html, /No tests were executed/);
	assert.match(html, /host evidence unavailable/);
	assert.equal(supportObservations(report)[0].kind, "missing");
	const directory = mkdtempSync(path.join(os.tmpdir(), "discofish-import-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const filename = path.join(directory, "archive.zip");
	writeFileSync(filename, "PK\u0003\u0004archive");
	assert.throws(() =>
		execFileSync(
			process.execPath,
			["scripts/import-support-reports.mjs", filename],
			{ stdio: "pipe" },
		),
	);
	writeFileSync(filename, "x".repeat(256 * 1024 + 1));
	assert.throws(
		() =>
			execFileSync(
				process.execPath,
				["scripts/import-support-reports.mjs", filename],
				{ stdio: "pipe" },
			),
		/256 KiB/,
	);
});

test("support dashboard surfaces a reported playback denial and escapes metadata", async () => {
	const { createSupportReport, parseSupportReport } = await import(
		"@discofish/protocol"
	);
	const { renderSupportDashboard, supportObservations } = await import(
		"./support-reports.mjs"
	);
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
				environment: { platform: "<img src=x onerror=alert(1)>" },
			},
		],
		"no-audio",
	);
	assert.match(supportObservations(report)[0].detail, /rejected playback/);
	const html = renderSupportDashboard([
		parseSupportReport(JSON.stringify(report)),
	]);
	assert.match(html, /playback not allowed/);
	assert.doesNotMatch(html, /<img/);
	assert.match(html, /unknown/);
});
