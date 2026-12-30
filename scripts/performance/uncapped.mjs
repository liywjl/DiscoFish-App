import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { abortOnInterrupt, runScenario } from "../capacity/run-scenario.mjs";

const directory = path.resolve(process.argv[2] ?? "test-results/uncapped-load");
if (!process.env.DISCOFISH_IROH_BINARY)
	throw new Error("Set DISCOFISH_IROH_BINARY to the Iroh build under test");
await mkdir(directory, { recursive: true });
const sweeps = [
	{
		name: "iroh-listeners",
		transport: "iroh",
		cases: [600, 1800, 2400, 3600].map((clients) => ({ clients, channels: 6 })),
	},
	{
		name: "iroh-channels",
		transport: "iroh",
		cases: [12, 24, 48, 96].map((channels) => ({ clients: 600, channels })),
	},
	{
		name: "local-listeners",
		transport: "local",
		cases: [1200, 2400, 4800].map((clients) => ({ clients, channels: 6 })),
	},
	{
		name: "local-channels",
		transport: "local",
		cases: [24, 48, 96].map((channels) => ({ clients: 600, channels })),
	},
	{ name: "legacy", transport: "p2p", cases: [{ clients: 1200, channels: 6 }] },
];

function evidencePaths(name) {
	const report = path.join(directory, `${name}.json`);
	const log = path.join(directory, `${name}.log`);
	if (existsSync(report) || existsSync(log))
		throw new Error(`Use a fresh output directory; ${name} already exists`);
	return { report, log };
}

async function probe(sweep, scenario, signal) {
	const name = `${sweep.transport}-${scenario.clients}-${scenario.channels}`;
	const { report, log } = evidencePaths(name);
	console.log(`Running ${name}`);
	const started = Date.now();
	const run = await runScenario(
		{
			...scenario,
			inputs: 3,
			admission: "unlimited",
			transport: sweep.transport,
			duration: 15,
			report,
		},
		{ logPath: log, signal },
	);
	const { clients, ...summary } = run.report ?? {
		passed: false,
		startupFailure: true,
	};
	if (summary.host) delete summary.host.samples;
	return {
		name,
		sweep: sweep.name,
		exit: { code: run.exitCode, signal: run.exitSignal },
		interrupted: signal.aborted,
		elapsedSeconds: (Date.now() - started) / 1000,
		...summary,
	};
}

async function runSweep(sweep, results, signal) {
	for (const scenario of sweep.cases) {
		const result = await probe(sweep, scenario, signal);
		results.push(result);
		await writeFile(
			path.join(directory, "sweep-summary.json"),
			JSON.stringify(results, null, 2),
		);
		console.log(
			JSON.stringify({
				name: result.name,
				passed: result.passed,
				cpu: result.host?.processTreeCpuPercentOneCore,
				p99: result.packetDelivery?.p99Ms,
				generatorCpu: result.generator?.nodeCpuPercentOneCore,
			}),
		);
		if (signal.aborted || !result.passed) return;
	}
}

const interrupt = abortOnInterrupt();
const results = [];
for (const sweep of sweeps) {
	if (interrupt.signal.aborted) break;
	await runSweep(sweep, results, interrupt.signal);
}
interrupt.release();
if (interrupt.signal.aborted) process.exitCode = 130;
