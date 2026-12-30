import { execFileSync } from "node:child_process";
import fs from "node:fs";

const ticksPerSecond =
	process.platform === "linux"
		? Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }))
		: null;

const isVanishedProcess = (error) =>
	error.code === "ENOENT" || error.code === "ESRCH";

function readProcessUsage(pid) {
	const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
	const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
	const ticks = Number(fields[11]) + Number(fields[12]);
	const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
	const rssKiB = Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0);
	const children = fs
		.readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8")
		.trim();
	return {
		cpuMicroseconds: (ticks / ticksPerSecond) * 1e6,
		rssBytes: rssKiB * 1024,
		children: children ? children.split(/\s+/).map(Number) : [],
	};
}

export function processTreeUsage(pid = process.pid) {
	if (ticksPerSecond === null) return null;
	const pending = [pid];
	const visited = new Set();
	let cpuMicroseconds = 0;
	let rssBytes = 0;
	while (pending.length) {
		const current = pending.pop();
		if (visited.has(current)) continue;
		visited.add(current);
		try {
			const usage = readProcessUsage(current);
			cpuMicroseconds += usage.cpuMicroseconds;
			rssBytes += usage.rssBytes;
			pending.push(...usage.children);
		} catch (error) {
			if (!isVanishedProcess(error)) throw error;
		}
	}
	return { cpuMicroseconds, rssBytes, processes: visited.size };
}
