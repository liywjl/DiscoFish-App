import os from "node:os";
import type { SystemSnapshot } from "../../../shared/host-payloads";
import { startMemoryPolling } from "./memory-polling";
import { RollingWindow } from "./rolling-window";

const PERF_INTERVAL_MS = 1000;
const ENCODE_TIME_WINDOW = 100;
const MINIMUM_SAMPLE_SECONDS = 0.001;

type CpuTimes = os.CpuInfo["times"];

export type AudioQualityCounters = {
	framesEncoded: number;
	framesDropped: number;
	softBackpressureDrops: number;
	hardBackpressureDisconnects: number;
	encodeErrors: number;
	inputSamplesClipped: number;
	inputSamplesInvalid: number;
	encodeTimes: RollingWindow;
};

function readCpuTimes(): CpuTimes[] {
	return os.cpus().map((cpu) => ({ ...cpu.times }));
}

function totalCpuTime(times: CpuTimes): number {
	return times.user + times.nice + times.sys + times.irq + times.idle;
}

function cpuBusyPercent(previous: CpuTimes[], next: CpuTimes[]): number {
	// Aggregate across cores
	let idleDelta = 0;
	let totalDelta = 0;
	next.forEach((current, index) => {
		const earlier = previous[index];
		if (!earlier) return;
		totalDelta += totalCpuTime(current) - totalCpuTime(earlier);
		idleDelta += current.idle - earlier.idle;
	});
	if (totalDelta <= 0) return 0;
	const usage = (1 - idleDelta / totalDelta) * 100;
	return Math.max(0, Math.min(100, usage));
}

function roundToHundredths(value: number): number {
	return Math.round(value * 100) / 100;
}

export class PerfMetrics {
	readonly audio: AudioQualityCounters = {
		framesEncoded: 0,
		framesDropped: 0,
		softBackpressureDrops: 0,
		hardBackpressureDisconnects: 0,
		encodeErrors: 0,
		inputSamplesClipped: 0,
		inputSamplesInvalid: 0,
		encodeTimes: new RollingWindow(ENCODE_TIME_WINDOW),
	};
	private readonly startedAt = Date.now();
	private audioBytesTotal = 0;
	private audioBytesSinceSample = 0;
	private audioBytesPerSec = 0;
	private lastNetSampleAt = performance.now();
	private cpuPercent = 0;
	private lastCpuTimes = readCpuTimes();
	private lastLagMs = 0;
	private osMemFree = os.freemem();
	private sampleExpected = performance.now() + PERF_INTERVAL_MS;
	private readonly stopMemoryPolling: () => void;
	// Sample independently of API reads so navigation and multiple readers cannot
	// shorten the CPU/network measurement window.
	private readonly timer = setInterval(() => this.sample(), PERF_INTERVAL_MS);

	constructor(platform: NodeJS.Platform) {
		this.stopMemoryPolling = startMemoryPolling(
			(bytes) => {
				this.osMemFree = bytes;
			},
			{ platform },
		);
	}

	recordSentAudio(bytes: number) {
		this.audioBytesTotal += bytes;
		this.audioBytesSinceSample += bytes;
	}

	stop() {
		clearInterval(this.timer);
		this.stopMemoryPolling();
	}

	snapshot(): SystemSnapshot {
		const now = Date.now();
		const load = os.loadavg();
		return {
			now,
			uptimeSec: Math.floor((now - this.startedAt) / 1000),
			cpu: {
				percent: this.cpuPercent,
				cores: this.lastCpuTimes.length,
				load1: load[0],
				load5: load[1],
				load15: load[2],
			},
			memory: this.memorySnapshot(),
			network: {
				audioBytesPerSec: this.audioBytesPerSec,
				audioBytesTotal: this.audioBytesTotal,
			},
			eventLoop: { lagMs: this.lastLagMs },
			audioQuality: this.audioQualitySnapshot(),
		};
	}

	private sample() {
		const now = performance.now();
		this.lastLagMs = Math.max(0, now - this.sampleExpected);
		this.sampleExpected = now + PERF_INTERVAL_MS;
		const nextCpuTimes = readCpuTimes();
		this.cpuPercent = cpuBusyPercent(this.lastCpuTimes, nextCpuTimes);
		this.lastCpuTimes = nextCpuTimes;
		const elapsedSeconds = Math.max(
			MINIMUM_SAMPLE_SECONDS,
			(now - this.lastNetSampleAt) / 1000,
		);
		this.audioBytesPerSec = this.audioBytesSinceSample / elapsedSeconds;
		this.audioBytesSinceSample = 0;
		this.lastNetSampleAt = now;
	}

	private memorySnapshot() {
		const processMemory = process.memoryUsage();
		return {
			total: os.totalmem(),
			free: this.osMemFree,
			processRss: processMemory.rss,
			processHeapUsed: processMemory.heapUsed,
			processHeapTotal: processMemory.heapTotal,
			processExternal: processMemory.external,
			processArrayBuffers: processMemory.arrayBuffers,
		};
	}

	private audioQualitySnapshot() {
		const { encodeTimes, ...counters } = this.audio;
		return {
			...counters,
			averageEncodeTimeMs: roundToHundredths(encodeTimes.average),
			maxEncodeTimeMs: encodeTimes.max,
		};
	}
}
