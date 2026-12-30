import { fork, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "../verification/process.mjs";

export { forkHost } from "./host-process.mjs";

export const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
export const capacityCli = "scripts/capacity/cli.mjs";
const legacyCapacityCli = "scripts/capacity-test.cjs";
const deadlineGraceSeconds = 240;

export function capacityArgs(options) {
	return Object.entries(options).flatMap(([name, value]) => [
		`--${name}`,
		String(value),
	]);
}

function capacityCliIn(root) {
	if (existsSync(path.join(root, capacityCli))) return capacityCli;
	return legacyCapacityCli;
}

async function readReport(reportPath) {
	try {
		return JSON.parse(await readFile(reportPath, "utf8"));
	} catch {
		return null;
	}
}

function runInTerminal(command, { cwd, env }) {
	return new Promise((resolve, reject) => {
		const child = spawn(command[0], command.slice(1), {
			cwd,
			env,
			stdio: "inherit",
		});
		child.once("error", reject);
		child.once("exit", (exitCode, exitSignal) =>
			resolve({ exitCode, exitSignal }),
		);
	});
}

function runToLog(command, { cwd, env, logPath, signal, duration }) {
	return runCommand(command, {
		cwd,
		env,
		logPath,
		signal,
		timeoutMs: (duration + deadlineGraceSeconds) * 1000,
	});
}

export async function runScenario(
	options,
	{ root = repositoryRoot, env = process.env, logPath, signal } = {},
) {
	const cwd = path.resolve(root);
	const command = [
		process.execPath,
		capacityCliIn(cwd),
		...capacityArgs(options),
	];
	const result = logPath
		? await runToLog(command, {
				cwd,
				env,
				logPath,
				signal,
				duration: options.duration,
			})
		: await runInTerminal(command, { cwd, env });
	return { ...result, report: await readReport(options.report) };
}

export function forkGenerator(options, { env }) {
	return fork(path.join(repositoryRoot, capacityCli), capacityArgs(options), {
		env,
		stdio: ["ignore", "inherit", "inherit", "ipc"],
	});
}

export function withoutInheritedOverrides(names) {
	const cleared = Object.fromEntries(names.map((name) => [name, undefined]));
	return { ...process.env, ...cleared };
}

export function abortOnInterrupt() {
	const controller = new AbortController();
	const abort = () => controller.abort();
	process.on("SIGINT", abort);
	process.on("SIGTERM", abort);
	return {
		signal: controller.signal,
		release() {
			process.off("SIGINT", abort);
			process.off("SIGTERM", abort);
		},
	};
}
