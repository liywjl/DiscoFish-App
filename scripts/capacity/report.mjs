import { writeFileSync } from "node:fs";
import os from "node:os";
import { capacityAssertions } from "./assertions.mjs";
import { isCoordinatedShard } from "./coordinated-host.mjs";
import { reportableRecord } from "./listeners.mjs";
import {
	subscriptionCount,
	summarizeListeners,
	transitionSummaries,
} from "./stats.mjs";

const scope =
	"Synthetic capture-helper audio; host process-tree CPU/RSS includes live sidecars and excludes the load generator; summed RSS double-counts shared pages; separate host/client processes; loopback network. P2P mode uses distinct HyperDHT nodes and encrypted tunnels on a private DHT; Iroh mode uses distinct direct-loopback QUIC endpoints with connection reuse and no relays/discovery; no physical network, NAT traversal or phone playback.";

function admissionDetails(options) {
	return {
		listenerLimitRemoved: options.admission === "unlimited",
		channelsConfiguredDirectly: true,
		irohLoadTestBinary: process.env.DISCOFISH_IROH_BINARY ?? null,
		irohWorkers:
			process.env.DISCOFISH_HOST_IROH_THREADS ??
			process.env.DISCOFISH_IROH_THREADS ??
			"1",
	};
}

function environment() {
	return {
		cpu: os.cpus()[0].model,
		logicalCpus: os.cpus().length,
		ramBytes: os.totalmem(),
		platform: os.platform(),
		architecture: os.arch(),
		node: process.version,
	};
}

export function buildCapacityReport({
	options,
	records,
	host,
	startup,
	delivery,
	generator,
	failures,
}) {
	const healthyRecords = records.filter((record) => !record.slow);
	const slowRecords = records.filter((record) => record.slow);
	const healthy = summarizeListeners(healthyRecords);
	const subscriptions = subscriptionCount(records);
	const assertions = capacityAssertions({
		options,
		healthy,
		host,
		subscriptions,
	});
	return {
		createdAt: new Date().toISOString(),
		options,
		admission: admissionDetails(options),
		startup,
		environment: environment(),
		scope,
		actions: { subscriptions, slowReaders: slowRecords.length },
		healthy,
		slow: summarizeListeners(slowRecords),
		host,
		packetDelivery: delivery.summary({
			includeHistogram: isCoordinatedShard(),
		}),
		transitions: transitionSummaries(records),
		generator,
		failures,
		clients: records.map(reportableRecord),
		assertions,
		passed:
			assertions.every((assertion) => assertion.passed) &&
			failures.length === 0,
	};
}

function consoleSummary(report) {
	const { host } = report;
	return {
		passed: report.passed,
		healthy: report.healthy,
		slow: report.slow,
		hostCpuPercentOneCore: host.cpuPercentOneCore,
		peakHostRssMiB: host.peakRssBytes / 1024 / 1024,
		hostAudioMbps: (host.audioBytesTotal * 8) / host.durationSeconds / 1e6,
		hostBackpressure: host.audioQuality,
		generator: report.generator,
		report: report.options.report,
	};
}

export function publishCapacityReport(report) {
	if (report.options.report)
		writeFileSync(
			report.options.report,
			`${JSON.stringify(report, null, 2)}\n`,
		);
	console.log(JSON.stringify(consoleSummary(report), null, 2));
}
