import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { abortOnInterrupt, runScenario } from "../capacity/run-scenario.mjs";

const directory = path.resolve(
	process.argv[2] ?? "test-results/bottlenecks/run",
);
await mkdir(directory, { recursive: true });
if ((await readdir(directory)).length)
	throw new Error("Use an empty output directory");
const cases = [
	{ name: "inputs-1", channels: 6, inputs: 1 },
	{ name: "inputs-3", channels: 6, inputs: 3 },
	{ name: "inputs-8", channels: 6, inputs: 8 },
	{ name: "shared-6", channels: 6, inputs: 3, "source-mode": "shared" },
	{ name: "shared-24", channels: 24, inputs: 3, "source-mode": "shared" },
	{ name: "idle-94", channels: 6, inputs: 3, "idle-channels": 94 },
	{ name: "listeners-100", clients: 100, channels: 6, inputs: 3 },
	{
		name: "listeners-100-idle-500",
		clients: 100,
		channels: 6,
		inputs: 3,
		"idle-listeners": 500,
	},
	{ name: "channels-24", channels: 24, inputs: 3 },
];

function caseSummary(name, run) {
	if (!run.report) return { name, exitCode: run.exitCode, passed: false };
	const { samples, ...host } = run.report.host;
	return {
		name,
		exitCode: run.exitCode,
		passed: run.report.passed,
		options: run.report.options,
		host,
		healthy: run.report.healthy,
		packetDelivery: run.report.packetDelivery,
		generator: run.report.generator,
	};
}

const interrupt = abortOnInterrupt();
const results = [];
for (const { name, ...fixture } of cases) {
	if (interrupt.signal.aborted) break;
	console.log(`Running ${name}`);
	const run = await runScenario(
		{
			clients: 600,
			duration: 30,
			transport: "local",
			admission: "unlimited",
			...fixture,
			report: path.join(directory, `${name}.json`),
		},
		{ logPath: path.join(directory, `${name}.log`), signal: interrupt.signal },
	);
	const summary = caseSummary(name, run);
	results.push(summary);
	await writeFile(
		path.join(directory, "summary.json"),
		JSON.stringify(results, null, 2),
	);
	console.log(
		JSON.stringify({
			name,
			passed: summary.passed,
			cpu: summary.host?.cpuPercentOneCore,
			p99: summary.packetDelivery?.p99Ms,
		}),
	);
}
interrupt.release();

if (results.some((result) => result.exitCode !== 0 || !result.passed)) {
	process.exitCode = 1;
}
