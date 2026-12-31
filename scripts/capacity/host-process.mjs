import { fork } from "node:child_process";
import { once } from "node:events";

const hostChild = new URL("./host-child.mjs", import.meta.url);
const startupTimeoutMs = 30000;
const watchdogGraceSeconds = 180;
const killGraceMs = 3000;

function cpuProfilerArgs() {
	const directory = process.env.DISCOFISH_HOST_CPU_PROFILE_DIR;
	if (!directory) return [];
	return ["--cpu-prof", `--cpu-prof-dir=${directory}`];
}

export function launchHost(transport) {
	return fork(hostChild, [transport], {
		execArgv: cpuProfilerArgs(),
		stdio: ["ignore", "inherit", "inherit", "ipc"],
	});
}

function logProgress(sample) {
	const cpu = sample.cpuPercentOneCore.toFixed(1);
	const rssMiB = (sample.rssBytes / 1024 / 1024).toFixed(0);
	console.log(
		`Host at ${sample.elapsedSeconds.toFixed(0)}s: ${cpu}% of one CPU core, ${rssMiB} MiB RSS`,
	);
}

export function waitForHostReady(child) {
	return new Promise((resolve, reject) => {
		const timeout = setTimeout(
			() => reject(new Error("Host startup timed out")),
			startupTimeoutMs,
		);
		child.on("message", (message) => {
			if (message.type === "ready") {
				clearTimeout(timeout);
				resolve(message);
			}
			if (message.type === "failure") {
				clearTimeout(timeout);
				reject(new Error(message.error));
			}
		});
		child.once("error", reject);
	});
}

export function superviseHost(child, durationSeconds) {
	let stopping = false;
	let settle;
	const finished = new Promise((resolve, reject) => {
		settle = { resolve, reject };
	});
	finished.catch(() => {});
	child.on("message", (message) => {
		if (message.type === "progress") logProgress(message.sample);
		if (message.type === "finished") settle.resolve(message.host);
		if (message.type === "failure") settle.reject(new Error(message.error));
	});
	child.on("exit", (code) => {
		if (!stopping) settle.reject(new Error(`Host exited: ${code}`));
	});
	const watchdog = setTimeout(
		() => settle.reject(new Error("Capacity test timed out")),
		(durationSeconds + watchdogGraceSeconds) * 1000,
	);
	return {
		finished,
		isStopping: () => stopping,
		stop() {
			stopping = true;
			clearTimeout(watchdog);
		},
	};
}

const isRunning = (child) =>
	child.exitCode === null && child.signalCode === null;

export async function shutdownHost(child) {
	if (child.connected) child.send({ type: "shutdown" });
	const killTimer = setTimeout(() => child.kill("SIGKILL"), killGraceMs);
	if (isRunning(child)) await once(child, "exit").catch(() => {});
	clearTimeout(killTimer);
}
