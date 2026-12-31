import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
export const capacityCli = "scripts/capacity/cli.mjs";

export function capacityArgs(options) {
	return Object.entries(options).flatMap(([name, value]) => [
		`--${name}`,
		String(value),
	]);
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

export async function runScenario(
	options,
	{ root = repositoryRoot, env = process.env } = {},
) {
	const cwd = path.resolve(root);
	const command = [process.execPath, capacityCli, ...capacityArgs(options)];
	const result = await runInTerminal(command, { cwd, env });
	return { ...result, report: await readReport(options.report) };
}

export function withoutInheritedOverrides(names) {
	const cleared = Object.fromEntries(names.map((name) => [name, undefined]));
	return { ...process.env, ...cleared };
}
