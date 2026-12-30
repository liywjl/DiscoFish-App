import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const electron = process.argv[2];
if (process.platform !== "linux" || !electron)
	throw new Error(
		"Usage: node scripts/performance/startup.mjs /absolute/path/to/DiscoFish (Linux, active display)",
	);
const ticksPerSecond = Number(
	execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }),
);
const listenerPort = 3456;
const startupTimeoutMs = 15000;
const idleSampleCount = 11;
const idleSampleIntervalMs = 500;
const metricPrefix = "DISCOFISH_METRIC ";
const runs = [];
const env = { ...process.env };
delete env.WAYLAND_DISPLAY;

async function assertPortAvailable(port) {
	const server = net.createServer();
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, () => server.close(resolve));
	});
}

async function readProcessStat(pid) {
	try {
		const stat = await readFile(`/proc/${pid}/stat`, "utf8");
		const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
		return {
			pid: Number(pid),
			parent: Number(fields[1]),
			ticks: Number(fields[11]) + Number(fields[12]),
		};
	} catch {
		return null;
	}
}

async function listProcesses() {
	const pids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
	const stats = await Promise.all(pids.map(readProcessStat));
	return stats.filter(Boolean);
}

function descendantsOf(rootPid, processes) {
	const owned = new Set([rootPid]);
	let changed = true;
	while (changed) {
		const adopted = processes.filter(
			(entry) => owned.has(entry.parent) && !owned.has(entry.pid),
		);
		for (const entry of adopted) owned.add(entry.pid);
		changed = adopted.length > 0;
	}
	return processes.filter(({ pid }) => owned.has(pid));
}

async function residentKiB(pid) {
	const status = await readFile(`/proc/${pid}/status`, "utf8");
	return Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0);
}

async function proportionalKiB(pid) {
	const smaps = await readFile(`/proc/${pid}/smaps_rollup`, "utf8");
	return Number(smaps.match(/^Pss:\s+(\d+)/m)?.[1] ?? 0);
}

async function processTree(rootPid) {
	const selected = descendantsOf(rootPid, await listProcesses());
	let rssKiB = 0;
	let pssKiB = 0;
	let pssComplete = true;
	for (const { pid } of selected) {
		try {
			rssKiB += await residentKiB(pid);
			pssKiB += await proportionalKiB(pid);
		} catch {
			pssComplete = false;
		}
	}
	return { rssKiB, pssKiB: pssComplete ? pssKiB : null, processes: selected };
}

async function listenerResponds() {
	try {
		const response = await fetch(`http://127.0.0.1:${listenerPort}/`, {
			signal: AbortSignal.timeout(100),
		});
		await response.arrayBuffer();
		return response.ok;
	} catch {
		return false;
	}
}

function windowIsMapped(pid) {
	try {
		const windows = execFileSync(
			"xdotool",
			["search", "--onlyvisible", "--pid", String(pid)],
			{ env, stdio: ["ignore", "pipe", "ignore"] },
		);
		return windows.toString().trim().length > 0;
	} catch {
		return false;
	}
}

function launchApp(profile) {
	const child = spawn(
		electron,
		["--ozone-platform=x11", `--user-data-dir=${profile}`],
		{ cwd: root, env, detached: true, stdio: ["ignore", "pipe", "pipe"] },
	);
	const app = { child, logs: "" };
	const collect = (data) => {
		app.logs += data;
	};
	child.stdout.on("data", collect);
	child.stderr.on("data", collect);
	return app;
}

const hasExited = (child) =>
	child.exitCode !== null || child.signalCode !== null;

async function waitUntilReady(app, started) {
	const readiness = {};
	const elapsed = () => performance.now() - started;
	const awaitingHttp = () => readiness.httpReadyMs === undefined;
	const awaitingWindow = () => readiness.windowMappedMs === undefined;
	while (awaitingHttp() || awaitingWindow()) {
		if (hasExited(app.child) || elapsed() > startupTimeoutMs)
			throw new Error(`Startup failed: ${app.logs}`);
		if (awaitingHttp() && (await listenerResponds()))
			readiness.httpReadyMs = elapsed();
		if (awaitingWindow() && windowIsMapped(app.child.pid))
			readiness.windowMappedMs = elapsed();
		await delay(10);
	}
	return readiness;
}

async function sampleIdle(pid, started) {
	const samples = [];
	const initialTicks = new Map();
	const finalTicks = new Map();
	const idleStarted = performance.now();
	for (let index = 0; index < idleSampleCount; index++) {
		const sample = await processTree(pid);
		for (const entry of sample.processes) {
			if (index === 0) initialTicks.set(entry.pid, entry.ticks);
			finalTicks.set(entry.pid, entry.ticks);
		}
		samples.push({ ...sample, atMs: performance.now() - started });
		if (index < idleSampleCount - 1) await delay(idleSampleIntervalMs);
	}
	const usedTicks = [...finalTicks].reduce(
		(sum, [pid, ticks]) => sum + ticks - (initialTicks.get(pid) ?? 0),
		0,
	);
	const idleSeconds = (performance.now() - idleStarted) / 1000;
	const cpuPercentOneCore = (usedTicks / ticksPerSecond / idleSeconds) * 100;
	return { samples, cpuPercentOneCore };
}

const startupMetrics = (logs) =>
	logs
		.split("\n")
		.filter((line) => line.startsWith(metricPrefix))
		.map((line) => JSON.parse(line.slice(metricPrefix.length)));

async function stopApp(child) {
	const signalGroup = (signal) => {
		try {
			process.kill(-child.pid, signal);
		} catch {}
	};
	signalGroup("SIGTERM");
	await delay(500);
	signalGroup("SIGKILL");
}

async function run() {
	await assertPortAvailable(listenerPort);
	const profile = await mkdtemp(path.join(os.tmpdir(), "discofish-boot-"));
	await writeFile(path.join(profile, "install-location-prompt-shown"), "");
	const started = performance.now();
	const app = launchApp(profile);
	try {
		const { httpReadyMs, windowMappedMs } = await waitUntilReady(app, started);
		await delay(2000);
		const idle = await sampleIdle(app.child.pid, started);
		return {
			httpReadyMs,
			windowMappedMs,
			cpuPercentOneCore: idle.cpuPercentOneCore,
			metrics: startupMetrics(app.logs),
			samples: idle.samples,
		};
	} finally {
		await stopApp(app.child);
		await rm(profile, { recursive: true, force: true });
	}
}

for (let round = 0; round < 3; round++) {
	console.error(`Startup measurement: round ${round + 1}`);
	runs.push(await run());
}
console.log(
	JSON.stringify(
		{
			createdAt: new Date().toISOString(),
			cpu: os.cpus()[0].model,
			node: process.version,
			display: process.env.DISPLAY,
			electron,
			scope:
				"Warm filesystem caches; fresh profiles; idle app process trees with real Linux capture helpers and no selected input; X11; RSS sums shared pages more than once. PSS is null if any process is unreadable. GPU VRAM and compositor excluded. Window mapped and listener HTTP readiness are not complete UI usability.",
			runs,
		},
		null,
		2,
	),
);
