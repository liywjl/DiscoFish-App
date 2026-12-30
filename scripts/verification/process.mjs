import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { finished } from "node:stream/promises";

function killWindowsProcessTree(child, force) {
	const args = ["/pid", String(child.pid), "/t"];
	if (force) args.push("/f");
	const killer = spawn("taskkill", args, { stdio: "ignore" });
	killer.on("error", () => child.kill());
}

function killProcessGroup(child, force) {
	try {
		process.kill(-child.pid, force ? "SIGKILL" : "SIGTERM");
	} catch (error) {
		if (error.code !== "ESRCH") throw error;
	}
}

function killProcessTree(child, force) {
	if (process.platform === "win32") killWindowsProcessTree(child, force);
	else killProcessGroup(child, force);
}

function commandStatus({ exitCode, launchFailed, timedOut, aborted }) {
	if (aborted) return "interrupted";
	if (timedOut) return "timed-out";
	if (launchFailed) return "unavailable";
	if (exitCode !== 0) return "failed";
	return "passed";
}

export async function runCommand(
	command,
	{ cwd, env, logPath, timeoutMs, signal },
) {
	const started = performance.now();
	const log = createWriteStream(logPath, { mode: 0o600 });
	let bytes = 0;
	let truncated = false;
	let timedOut = false;
	let launchFailed = false;
	let killTimer;
	let logError;
	log.on("error", (error) => {
		logError = error;
		stop();
	});
	const child = spawn(command[0], command.slice(1), {
		cwd,
		env: { ...process.env, ...env },
		detached: process.platform !== "win32",
		stdio: ["ignore", "pipe", "pipe"],
	});
	function stop(force = false) {
		if (!child.pid) return;
		killProcessTree(child, force);
		if (!force && !killTimer) killTimer = setTimeout(() => stop(true), 1500);
	}
	function append(chunk) {
		const remaining = Math.max(0, 2 * 1024 * 1024 - bytes);
		const part = chunk.subarray(0, remaining);
		bytes += part.length;
		if (part.length) log.write(part);
		if (chunk.length > remaining) truncated = true;
	}
	child.stdout.on("data", append);
	child.stderr.on("data", append);
	const timer = setTimeout(() => {
		timedOut = true;
		stop();
	}, timeoutMs);
	const abort = () => stop();
	signal?.addEventListener("abort", abort, { once: true });
	if (signal?.aborted) stop();
	const result = await new Promise((resolve) => {
		child.on("error", () => {
			launchFailed = true;
		});
		child.on("close", (exitCode, exitSignal) =>
			resolve({ exitCode, exitSignal }),
		);
	});
	if (timedOut || signal?.aborted || result.exitCode !== 0) stop(true);
	clearTimeout(timer);
	clearTimeout(killTimer);
	signal?.removeEventListener("abort", abort);
	if (truncated) log.write("\n[Output truncated at 2 MiB]\n");
	if (logError) throw logError;
	log.end();
	await finished(log);
	return {
		...result,
		status: commandStatus({
			exitCode: result.exitCode,
			launchFailed,
			timedOut,
			aborted: signal?.aborted,
		}),
		durationMs: Math.round(performance.now() - started),
		truncated,
	};
}
