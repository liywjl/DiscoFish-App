import { monitorEventLoopDelay } from "node:perf_hooks";
import { processTreeUsage } from "./process-tree.mjs";

const packetIntervalMs = 20;
const packetsPerSecond = 1000 / packetIntervalMs;
const samplesPerProgressReport = 30;
const finishGraceMs = 100;

const cpuPercentOneCore = (usage, elapsedMs) =>
	(usage.user + usage.system) / (elapsedMs * 10);

export class HostMeasurement {
	#capture;
	#sourcePackets;
	#onProgress;
	#lag = monitorEventLoopDelay({ resolution: 10 });
	#samples = [];
	#sentTicks = 0;
	#maxFeedDelayMs = 0;
	#timers = {};
	#started;
	#cpuStarted;
	#treeStarted;
	#previousCpu;
	#previousSampleAt;

	constructor({ capture, sourcePackets, onProgress }) {
		this.#capture = capture;
		this.#sourcePackets = sourcePackets;
		this.#onProgress = onProgress;
	}

	measure(durationSeconds) {
		this.#started = performance.now();
		this.#cpuStarted = process.cpuUsage();
		this.#treeStarted = processTreeUsage();
		this.#previousCpu = this.#cpuStarted;
		this.#previousSampleAt = this.#started;
		this.#lag.enable();
		this.#feed(Math.floor(durationSeconds * packetsPerSecond));
		this.#timers.sample = setInterval(() => this.#sample(), 1000);
		return new Promise((resolve) => {
			this.#timers.end = setTimeout(
				() => resolve(this.#finish()),
				durationSeconds * 1000 + finishGraceMs,
			);
		});
	}

	stop() {
		clearTimeout(this.#timers.feed);
		clearTimeout(this.#timers.end);
		clearInterval(this.#timers.sample);
	}

	#elapsedMs() {
		return performance.now() - this.#started;
	}

	#feed(totalTicks) {
		const elapsed = this.#elapsedMs();
		const dueTicks = Math.min(
			totalTicks,
			Math.floor(elapsed / packetIntervalMs),
		);
		this.#recordFeedDelay(dueTicks, elapsed);
		this.#sendUntil(dueTicks);
		if (this.#sentTicks < totalTicks) this.#scheduleFeed(totalTicks);
	}

	#recordFeedDelay(dueTicks, elapsed) {
		if (dueTicks <= this.#sentTicks) return;
		const lateness = elapsed - (this.#sentTicks + 1) * packetIntervalMs;
		this.#maxFeedDelayMs = Math.max(this.#maxFeedDelayMs, lateness);
	}

	#sendUntil(dueTicks) {
		while (this.#sentTicks < dueTicks) {
			for (const packets of this.#sourcePackets)
				this.#capture.send(packets[this.#sentTicks % packets.length]);
			this.#sentTicks++;
		}
	}

	#scheduleFeed(totalTicks) {
		const nextTickAt = (this.#sentTicks + 1) * packetIntervalMs;
		this.#timers.feed = setTimeout(
			() => this.#feed(totalTicks),
			Math.max(1, nextTickAt - this.#elapsedMs()),
		);
	}

	#sample() {
		const now = performance.now();
		this.#samples.push({
			elapsedSeconds: (now - this.#started) / 1000,
			cpuPercentOneCore: cpuPercentOneCore(
				process.cpuUsage(this.#previousCpu),
				now - this.#previousSampleAt,
			),
			rssBytes: process.memoryUsage().rss,
			processTree: processTreeUsage(),
			eventLoopP99Ms: this.#lag.percentile(99) / 1e6,
			eventLoopMaxMs: this.#lag.max / 1e6,
		});
		this.#previousCpu = process.cpuUsage();
		this.#previousSampleAt = now;
		this.#lag.reset();
		if (this.#samples.length % samplesPerProgressReport === 0)
			this.#onProgress(this.#samples.at(-1));
	}

	#processTreeCpu(tree, elapsed) {
		if (!tree || !this.#treeStarted) return null;
		const used = tree.cpuMicroseconds - this.#treeStarted.cpuMicroseconds;
		return used / (elapsed * 10);
	}

	#peakProcessTreeRss(tree) {
		if (!tree) return null;
		return Math.max(
			...this.#samples.map((entry) => entry.processTree.rssBytes),
		);
	}

	#finish() {
		this.stop();
		const elapsed = this.#elapsedMs();
		this.#sample();
		this.#lag.disable();
		const tree = processTreeUsage();
		return {
			durationSeconds: elapsed / 1000,
			cpuPercentOneCore: cpuPercentOneCore(
				process.cpuUsage(this.#cpuStarted),
				elapsed,
			),
			processTreeCpuPercentOneCore: this.#processTreeCpu(tree, elapsed),
			peakProcessTreeRssBytes: this.#peakProcessTreeRss(tree),
			peakRssBytes: Math.max(...this.#samples.map((entry) => entry.rssBytes)),
			maxFeedDelayMs: this.#maxFeedDelayMs,
			sourceSecondsPerStream: this.#sentTicks / packetsPerSecond,
			samples: this.#samples,
		};
	}
}
