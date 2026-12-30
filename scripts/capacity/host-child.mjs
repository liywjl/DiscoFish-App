import { reportFailure } from "./failure.mjs";
import { HostMeasurement } from "./host-measurement.mjs";
import { startPeerTransport } from "./host-peers.mjs";
import { startSyntheticHost } from "./host-server.mjs";
import { makeSourcePackets } from "./source-audio.mjs";

async function hostResult(host, peers, measured, requestedSeconds) {
	const { samples, ...usage } = measured;
	const metrics = await host.fetchMetrics();
	return {
		...usage,
		requestedSeconds,
		samples,
		audioQuality: metrics.audioQuality,
		resources: metrics.resources,
		audioBytesTotal: metrics.network.audioBytesTotal,
		connectedPeers: await peers.connectedPeers(),
	};
}

async function shutdown(host, peers, measurement) {
	measurement.stop();
	host.capture.terminate();
	await peers.close();
	await host.server.close();
	process.exit(0);
}

async function runHost(transport, fixture) {
	const host = await startSyntheticHost(fixture);
	const peers = await startPeerTransport(transport, host.port);
	const measurement = new HostMeasurement({
		capture: host.capture,
		sourcePackets: Array.from({ length: host.sourceCount }, (_, index) =>
			makeSourcePackets(index + 1),
		),
		onProgress: (sample) => process.send({ type: "progress", sample }),
	});
	const measureAndReport = async (duration) => {
		const measured = await measurement.measure(duration);
		const result = await hostResult(host, peers, measured, duration);
		process.send({ type: "finished", host: result });
	};
	process.on("message", (message) => {
		if (message.type === "start")
			measureAndReport(message.duration).catch(reportFailure);
		if (message.type === "shutdown")
			shutdown(host, peers, measurement).catch(reportFailure);
	});
	process.send({
		type: "ready",
		port: host.port,
		hostTimeOrigin: performance.timeOrigin,
		...peers.ready,
	});
}

const [transport, fixture] = process.argv.slice(2);
runHost(transport, JSON.parse(fixture)).catch(reportFailure);
