import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AutomationSetup } from "../../../shared/automation";

const marker = "DiscoFish managed command launcher";
function shellQuote(value: string) {
	return `'${value.replaceAll("'", `'"'"'`)}'`;
}
// PowerShell also ends a single-quoted string on typographic quotes, which
// names like O’Brien contain. Doubling the same character escapes it.
function powerShellQuoted(value: string) {
	return value.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&");
}
export function launcherContents(
	executable: string,
	args: string[],
	platform: NodeJS.Platform,
) {
	if ([executable, ...args].some((value) => /[\r\n\0]/.test(value)))
		throw new Error("Application path contains unsupported characters.");
	if (platform === "win32") {
		if ([executable, ...args].some((value) => /["%!]/.test(value)))
			throw new Error(
				"Move DiscoFish to a path without quotes, percent signs or exclamation marks before installing the command.",
			);
		// cmd.exe reads batch files in the OEM code page, so a UTF-8 path like
		// C:\Users\José would name a file that doesn't exist.
		const isAscii = [executable, ...args].every((value) =>
			/^[ -~]*$/.test(value),
		);
		const codePage = isAscii ? "" : "chcp 65001 >nul\r\n";
		return `@echo off\r\nrem ${marker}\r\n${codePage}"${executable}" ${args.map((arg) => `"${arg}"`).join(" ")} %*\r\n`;
	}
	return `#!/bin/sh\n# ${marker}\nexec ${[executable, ...args].map(shellQuote).join(" ")} "$@"\n`;
}
export function createLauncher(options: {
	executable: string;
	args: string[];
	platform?: NodeJS.Platform;
	directory?: string;
}) {
	const platform = options.platform ?? process.platform;
	const directory =
		options.directory ?? path.join(os.homedir(), ".local", "bin");
	const launcherPath = path.join(
		directory,
		platform === "win32" ? "discofish.cmd" : "discofish",
	);
	const args =
		platform === "linux"
			? ["--ozone-platform=headless", "--disable-gpu", ...options.args]
			: options.args;

	async function installed() {
		let content: string;
		try {
			content = launcherContents(options.executable, args, platform);
		} catch {
			return false;
		}
		try {
			const stat = await fs.lstat(launcherPath);
			return (
				stat.isFile() && (await fs.readFile(launcherPath, "utf8")) === content
			);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
			throw error;
		}
	}
	async function checkManaged() {
		try {
			const stat = await fs.lstat(launcherPath);
			if (
				!stat.isFile() ||
				!(await fs.readFile(launcherPath, "utf8"))
					.split(/\r?\n/)
					.slice(0, 2)
					.some((line) => line === `# ${marker}` || line === `rem ${marker}`)
			)
				throw new Error(
					`An unrelated file exists at ${launcherPath}. Choose another location manually.`,
				);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		}
	}
	return {
		async status(enabled: boolean): Promise<AutomationSetup> {
			return {
				enabled,
				installed: await installed(),
				launcherPath,
				command:
					platform === "win32"
						? `& '${powerShellQuoted(launcherPath)}' status --json`
						: `${shellQuote(launcherPath)} status --json`,
				pathHint: `Add ${directory} to your user PATH to run discofish by name. The full path works immediately.`,
				mcpConfig: JSON.stringify(
					{
						mcpServers: {
							discofish: {
								command: options.executable,
								args: [...args, "mcp"],
							},
						},
					},
					null,
					2,
				),
			};
		},
		async install() {
			const content = launcherContents(options.executable, args, platform);
			await fs.mkdir(directory, { recursive: true });
			await checkManaged();
			const temporary = `${launcherPath}.${process.pid}.tmp`;
			try {
				await fs.writeFile(temporary, content, { mode: 0o755, flag: "wx" });
				await fs.rename(temporary, launcherPath);
			} finally {
				await fs.rm(temporary, { force: true });
			}
		},
		async uninstall() {
			await checkManaged();
			await fs.rm(launcherPath, { force: true });
		},
	};
}
