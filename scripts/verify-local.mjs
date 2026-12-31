#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	closeSync,
	mkdirSync,
	openSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { collectEvidence } from "./verification/evidence.mjs";
import { runCommand } from "./verification/process.mjs";
import { coverageGaps, makeProfile } from "./verification/profiles.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { values } = parseArgs({
	options: {
		profile: { type: "string", default: "quick" },
		seed: { type: "string", default: "42" },
		duration: { type: "string" },
		list: { type: "boolean", default: false },
	},
});
const seed = Number(values.seed);
const duration = Number(
	values.duration ?? (values.profile === "soak" ? 1200 : 12),
);
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
	throw new Error("Seed must be an unsigned 32-bit integer");
if (!Number.isInteger(duration) || duration < 10 || duration > 7200)
	throw new Error("Duration must be 10–7200 seconds");
const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
const relativeOutput = `test-results/verification/${runId}`;
const output = path.join(root, relativeOutput);
const checks = makeProfile(values.profile, {
	output: relativeOutput,
	duration,
});
const buildDependentChecks = new Set([
	"browser-playback",
	"capacity-local",
	"capacity-disruption",
	"capacity-p2p",
]);
const dependsOnBuild = (entry) => buildDependentChecks.has(entry.name);
const isBuild = (entry) => entry.name.startsWith("build-");

function acquireLock(lockPath) {
	mkdirSync(path.dirname(lockPath), { recursive: true });
	let lock;
	try {
		lock = openSync(lockPath, "wx", 0o600);
	} catch {
		throw new Error(
			"Another verification run owns test-results/verification.lock. If its process has stopped, remove that stale lock and retry.",
		);
	}
	writeFileSync(lock, String(process.pid));
	return () => {
		closeSync(lock);
		unlinkSync(lockPath);
	};
}

function initialReport() {
	const git = (...args) =>
		execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
	return {
		schemaVersion: 1,
		status: "running",
		profile: values.profile,
		seed,
		startedAt: new Date().toISOString(),
		revision: git("rev-parse", "HEAD"),
		dirty: git("status", "--porcelain").length > 0,
		environment: {
			node: process.version,
			platform: process.platform,
			arch: process.arch,
			logicalCpus: os.availableParallelism(),
		},
		reproduce: `pnpm verify:local --profile ${values.profile} --seed ${seed} --duration ${duration}`,
		coverageGaps,
		checks: checks.map((entry) => ({ ...entry, status: "pending" })),
	};
}

function writeSummary(report) {
	writeFileSync(
		path.join(output, "summary.json"),
		`${JSON.stringify(report, null, 2)}\n`,
		{ mode: 0o600 },
	);
}

function printProblems(report) {
	const problems = report.checks.filter((entry) => entry.status !== "passed");
	for (const { status, name, reason, log } of problems) {
		const explanation = reason ?? `see ${path.join(output, log)}`;
		console.log(`${status}: ${name}: ${explanation}`);
	}
}

function skipReason(entry, { interrupted, buildFailed }) {
	if (interrupted) return "Run interrupted";
	if (buildFailed && dependsOnBuild(entry)) return "Required build failed";
	return null;
}

async function execute(entry, signal) {
	try {
		return await runCommand(entry.command, {
			cwd: root,
			env: {
				DISCOFISH_TEST_SEED: String(seed),
				DISCOFISH_LAB_OUTPUT: output,
			},
			logPath: path.join(output, entry.log),
			timeoutMs: entry.timeoutMs,
			signal,
		});
	} catch {
		return {
			status: "failed",
			durationMs: 0,
			reason: "Could not execute or retain command evidence",
		};
	}
}

function attachEvidence(entry) {
	try {
		collectEvidence(entry, output);
	} catch {
		entry.reason =
			"Expected machine-readable evidence is missing or invalid; inspect the command log";
		if (entry.status === "passed") entry.status = "failed";
	}
}

async function runCheck(entry, signal) {
	console.log(`Running ${entry.name}…`);
	entry.log = `${entry.name}.log`;
	Object.assign(entry, await execute(entry, signal));
	attachEvidence(entry);
	console.log(
		`${entry.status}: ${entry.name} (${(entry.durationMs / 1000).toFixed(1)}s)`,
	);
}

async function runChecks(report, signal) {
	let buildFailed = false;
	for (const entry of report.checks) {
		const reason = skipReason(entry, {
			interrupted: signal.aborted,
			buildFailed,
		});
		if (reason) {
			entry.status = "skipped";
			entry.reason = reason;
		} else {
			await runCheck(entry, signal);
			if (isBuild(entry) && entry.status !== "passed") buildFailed = true;
		}
		writeSummary(report);
	}
}

async function verify() {
	const releaseLock = acquireLock(
		path.join(root, "test-results", "verification.lock"),
	);
	const controller = new AbortController();
	const abort = () => controller.abort();
	process.on("SIGINT", abort);
	process.on("SIGTERM", abort);
	try {
		mkdirSync(output, { recursive: true, mode: 0o700 });
		const report = initialReport();
		writeSummary(report);
		await runChecks(report, controller.signal);
		const passed = report.checks.every((entry) => entry.status === "passed");
		report.status = passed ? "passed" : "failed";
		report.finishedAt = new Date().toISOString();
		writeSummary(report);
		printProblems(report);
		console.log(`Results: ${path.join(output, "summary.json")}`);
		if (!passed) process.exitCode = 1;
	} finally {
		process.off("SIGINT", abort);
		process.off("SIGTERM", abort);
		releaseLock();
	}
}

if (values.list) {
	console.log(JSON.stringify(checks, null, 2));
} else {
	await verify();
}
