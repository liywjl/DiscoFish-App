import { once } from "node:events";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { histogramPercentile, mergeHistograms } from "../capacity/delivery.mjs";
import { forkGenerator, forkHost } from "../capacity/run-scenario.mjs";

const listenersPerGenerator = 600;
const { values } = parseArgs({
	options: {
		clients: { type: "string", default: "2400" },
		channels: { type: "string", default: "6" },
		duration: { type: "string", default: "30" },
		transport: { type: "string", default: "iroh" },
		"host-workers": { type: "string", default: "1" },
		directory: { type: "string" },
	},
});
const clients = Number(values.clients);
const channels = Number(values.channels);
const duration = Number(values.duration);
const hostWorkers = Number(values["host-workers"]);
const isIntegerBetween = (value, min, max) =>
	Number.isSafeInteger(value) && value >= min && value <= max;
const validScenario =
	isIntegerBetween(clients, 1, 4800) &&
	isIntegerBetween(channels, 1, 256) &&
	Number.isSafeInteger(duration) &&
	duration >= 10;
if (!validScenario)
	throw new Error("Use 1–4800 clients, 1–256 channels, duration >=10");
if (!isIntegerBetween(hostWorkers, 1, 8))
	throw new Error("Use 1–8 host workers");
if (!["local", "iroh", "p2p"].includes(values.transport))
	throw new Error("Use local, iroh or p2p transport");
if (values.transport === "iroh" && !process.env.DISCOFISH_IROH_BINARY)
	throw new Error("Set DISCOFISH_IROH_BINARY to the Iroh build under test");
const directory = path.resolve(
	values.directory ??
		`test-results/uncapped-load/sharded-${values.transport}-${clients}-${channels}-${values["host-workers"]}-${duration}`,
);
await mkdir(directory, { recursive: true });
if ((await readdir(directory)).length)
	throw new Error(
		"Use an empty output directory to preserve previous evidence",
	);
const shardCount = Math.ceil(clients / listenersPerGenerator);
const shardReport = (index) => path.join(directory, `shard-${index}.json`);
const env = { ...process.env, DISCOFISH_IROH_THREADS: values["host-workers"] };
const host = forkHost(
	values.transport,
	{
		channelIds: Array.from({ length: channels }, (_, i) => `channel-${i + 1}`),
		inputs: 3,
		admission: "unlimited",
	},
	{ env },
);
const workers = [];
let finishing = false;
let failure;
let rejectRun;
const aborted = new Promise((_, reject) => {
	rejectRun = reject;
});
aborted.catch(() => {});
function abort(error) {
	if (finishing) return;
	rejectRun(error);
}
host.on("error", abort);
host.on("exit", (code) => abort(new Error(`Host exited ${code}`)));
host.on("message", (message) => {
	if (message.type === "failure") abort(new Error(message.error));
});
const deadline = setTimeout(
	() => abort(new Error("Sharded run exceeded deadline")),
	(duration + 180) * 1000,
);
function stop() {
	for (const worker of workers) worker.kill("SIGTERM");
	if (host.connected) host.send({ type: "shutdown" });
	setTimeout(() => host.kill("SIGKILL"), 3000).unref();
}
function forwardToWorkers(value) {
	for (const worker of workers)
		if (worker.connected) worker.send({ type: "host-message", value });
}

function waitForHost() {
	return new Promise((resolve) => {
		host.on("message", (message) => {
			if (message.type === "ready") resolve(message);
		});
	});
}

function barrier(onComplete) {
	const arrived = new Set();
	return (index) => {
		arrived.add(index);
		if (arrived.size === shardCount) onComplete();
	};
}

function coordinateShards(hostReady) {
	const prepared = barrier(() => {
		for (const worker of workers) worker.send({ type: "measurement-start" });
	});
	let startRequest;
	const started = barrier(() => host.send(startRequest));
	const hostRequests = {
		prepared: (index) => prepared(index),
		start: (index, request) => {
			startRequest = request;
			started(index);
		},
	};
	const shardMessages = {
		"generator-ready": (_index, worker) =>
			worker.send({ type: "host-message", value: hostReady }),
		"abort-host": (index) => abort(new Error(`Generator ${index} aborted`)),
		"host-request": (index, _worker, message) =>
			hostRequests[message.value.type]?.(index, message.value),
	};
	return (index, worker, message) =>
		shardMessages[message.type]?.(index, worker, message);
}

function startGenerator(index, onMessage) {
	const worker = forkGenerator(
		{
			clients: Math.min(
				listenersPerGenerator,
				clients - index * listenersPerGenerator,
			),
			channels,
			inputs: 3,
			admission: "unlimited",
			duration,
			transport: values.transport,
			report: shardReport(index),
		},
		{
			env: {
				...env,
				DISCOFISH_IROH_THREADS: "1",
				DISCOFISH_LOAD_COORDINATOR: "1",
				DISCOFISH_HOST_IROH_THREADS: values["host-workers"],
				DISCOFISH_TOTAL_CLIENTS: String(clients),
			},
		},
	);
	workers.push(worker);
	worker.on("error", abort);
	worker.on("message", (message) => onMessage(index, worker, message));
	return once(worker, "exit").then(([code, signal]) => ({ code, signal }));
}

function combineShards(reports, exitCodes) {
	const histogram = mergeHistograms(
		reports.map((report) => report.packetDelivery.histogram),
	);
	const { samples, ...hostSummary } = reports[0].host;
	return {
		clients,
		channels,
		inputsPerChannel: 3,
		duration,
		transport: values.transport,
		hostWorkers,
		passed:
			reports.every((r) => r.passed) && exitCodes.every((r) => r.code === 0),
		exitCodes,
		host: hostSummary,
		minAudioSeconds: Math.min(...reports.map((r) => r.healthy.minAudioSeconds)),
		p99Ms: histogramPercentile(histogram, 0.99),
		p95Ms: histogramPercentile(histogram, 0.95),
		timelineGaps: reports.reduce((n, r) => n + r.healthy.timelineGaps, 0),
		generatorNodeCpu: reports.map((r) => r.generator.nodeCpuPercentOneCore),
		generatorEventLoopP99Ms: reports.map((r) => r.generator.eventLoopP99Ms),
		maxArrivalGapMs: Math.max(...reports.map((r) => r.healthy.maxArrivalGapMs)),
		maxDeliveryMs: Math.max(...reports.map((r) => r.packetDelivery.maxMs)),
		scope:
			"One shared host; up to 600 listeners per generator process, each with one Rust worker. All run on this machine; no physical network/NAT/relay qualification. Host costs are counted once.",
	};
}

try {
	const hostReady = await Promise.race([aborted, waitForHost()]);
	host.on("message", forwardToWorkers);
	const onShardMessage = coordinateShards(hostReady);
	const exits = Array.from({ length: shardCount }, (_, index) =>
		startGenerator(index, onShardMessage),
	);
	const exitCodes = await Promise.race([aborted, Promise.all(exits)]);
	const reports = await Promise.all(
		workers.map((_, index) =>
			readFile(shardReport(index), "utf8").then(JSON.parse),
		),
	);
	const summary = combineShards(reports, exitCodes);
	await writeFile(
		path.join(directory, "summary.json"),
		JSON.stringify(summary, null, 2),
	);
	console.log(JSON.stringify(summary, null, 2));
	if (!summary.passed) process.exitCode = 1;
} catch (error) {
	failure = error.message;
	process.exitCode = 1;
	console.error(error);
} finally {
	finishing = true;
	clearTimeout(deadline);
	if (failure)
		await writeFile(
			path.join(directory, "failure.json"),
			JSON.stringify({ failure }),
		);
	stop();
}
