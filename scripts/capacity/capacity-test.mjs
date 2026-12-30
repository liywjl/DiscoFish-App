import { setTimeout as sleep } from "node:timers/promises";
import { DeliveryRecorder } from "./delivery.mjs";
import { isSlowReader, scheduleDisruption } from "./disruption.mjs";
import { startGeneratorUsage } from "./generator-usage.mjs";
import {
	launchHost,
	shutdownHost,
	superviseHost,
	waitForHostReady,
	waitForMeasurementStart,
} from "./host-process.mjs";
import { startListenerTransport } from "./listener-bridges.mjs";
import { createListenerRecord, ListenerFleet } from "./listeners.mjs";
import { channelIdsFor, hostFixture } from "./options.mjs";
import { buildCapacityReport, publishCapacityReport } from "./report.mjs";

const settleAfterFinishMs = 300;

function listenerRecordFactory(options, channelIds) {
	return (id) => {
		const slow = isSlowReader(options, id);
		return createListenerRecord({
			id,
			slow,
			channelId: channelIds[id % channelIds.length],
			codec: slow ? "pcm" : options.codec,
		});
	};
}

async function joinListeners({ fleet, options, channelIds }) {
	const joinStarted = performance.now();
	await fleet.openIdleListeners(options["idle-listeners"]);
	await fleet.connectListeners(
		options.clients,
		listenerRecordFactory(options, channelIds),
	);
	console.log(
		`Streaming to ${fleet.records.length} listeners across ${channelIds.join(", ")} (${options.scenario}, ${options.duration}s)`,
	);
	return performance.now() - joinStarted;
}

async function measure({ host, supervisor, fleet, transport, options }) {
	const channelIds = channelIdsFor(options);
	const failures = [];
	await waitForMeasurementStart(host);
	const finishGeneratorUsage = startGeneratorUsage(transport.pid);
	host.send({ type: "start", duration: options.duration });
	const timers = scheduleDisruption({ fleet, options, channelIds, failures });
	try {
		const hostResult = await supervisor.finished;
		await sleep(settleAfterFinishMs);
		return { host: hostResult, generator: finishGeneratorUsage(), failures };
	} finally {
		for (const timer of timers) clearTimeout(timer);
	}
}

export async function runCapacityTest(options) {
	const launchStarted = performance.now();
	const channelIds = channelIdsFor(options);
	const host = launchHost(options.transport, hostFixture(options));
	const supervisor = superviseHost(host, options.duration);
	const delivery = new DeliveryRecorder();
	let transport;
	let fleet;
	try {
		const ready = await Promise.race([
			waitForHostReady(host),
			supervisor.finished,
		]);
		const hostReadyMs = performance.now() - launchStarted;
		transport = await startListenerTransport(options.transport, ready);
		fleet = new ListenerFleet({
			ready,
			transport,
			delivery,
			isStopping: supervisor.isStopping,
		});
		const allListenersJoinedMs = await joinListeners({
			fleet,
			options,
			channelIds,
		});
		const measured = await measure({
			host,
			supervisor,
			fleet,
			transport,
			options,
		});
		const report = buildCapacityReport({
			options,
			records: fleet.records,
			startup: { hostReadyMs, allListenersJoinedMs },
			delivery,
			...measured,
		});
		publishCapacityReport(report);
		if (!report.passed) process.exitCode = 1;
	} finally {
		supervisor.stop();
		await fleet?.close();
		await transport?.close();
		await shutdownHost(host);
	}
}
