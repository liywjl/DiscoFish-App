import { monitorEventLoopDelay } from "node:perf_hooks";
import { processTreeUsage } from "./process-tree.mjs";

const transportUsage = (pid) => (pid ? processTreeUsage(pid) : null);

function transportCpuMicroseconds(started, ended) {
	if (!started || !ended) return 0;
	return ended.cpuMicroseconds - started.cpuMicroseconds;
}

export function startGeneratorUsage(transportPid) {
	const lag = monitorEventLoopDelay({ resolution: 10 });
	lag.enable();
	const started = performance.now();
	const cpuStarted = process.cpuUsage();
	const transportStarted = transportUsage(transportPid);
	return function finishGeneratorUsage() {
		lag.disable();
		const elapsed = performance.now() - started;
		const cpu = process.cpuUsage(cpuStarted);
		const transportEnded = transportUsage(transportPid);
		const nodeCpuMicroseconds = cpu.user + cpu.system;
		const totalCpuMicroseconds =
			nodeCpuMicroseconds +
			transportCpuMicroseconds(transportStarted, transportEnded);
		return {
			cpuPercentOneCore: totalCpuMicroseconds / (elapsed * 10),
			nodeCpuPercentOneCore: nodeCpuMicroseconds / (elapsed * 10),
			endRssBytes: process.memoryUsage().rss + (transportEnded?.rssBytes ?? 0),
			eventLoopP99Ms: lag.percentile(99) / 1e6,
			eventLoopMaxMs: lag.max / 1e6,
		};
	};
}
