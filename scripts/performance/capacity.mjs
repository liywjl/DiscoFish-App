import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
	repositoryRoot,
	runScenario,
	withoutInheritedOverrides,
} from "../capacity/run-scenario.mjs";

const directory = path.resolve(process.argv[2] ?? "test-results/performance");
const candidates = process.argv[3]
	? JSON.parse(await readFile(process.argv[3], "utf8"))
	: [{ name: "baseline", root: repositoryRoot }];
const cases = [
	{ clients: 500, transport: "local", scenario: "steady", duration: 45 },
	{ clients: 512, transport: "p2p", scenario: "steady", duration: 45 },
	{ clients: 512, transport: "p2p", scenario: "disruption", duration: 45 },
	{ clients: 500, transport: "p2p", scenario: "steady", duration: 180 },
];
const inheritedOverrides = [
	"DISCOFISH_AUDIO_PROCESSOR",
	"DISCOFISH_HOST_BUILD_ROOT",
];

const alternatingOrder = (index) =>
	index % 2 === 0 ? [...candidates] : [...candidates].reverse();
const skipsLocalCase = (scenario, candidate) =>
	scenario.transport === "local" && candidate.peerTransport;

function scenarioName(candidate, scenario) {
	const { clients, transport, duration } = scenario;
	return `${candidate.name}-${clients}-${transport}-${scenario.scenario}-${duration}`;
}

async function runCandidate(candidate, scenario) {
	const name = scenarioName(candidate, scenario);
	const options = {
		...scenario,
		codec: "opus",
		report: path.join(directory, `${name}.json`),
	};
	if (candidate.peerTransport) options.transport = candidate.peerTransport;
	console.log(`Running ${name}`);
	const run = await runScenario(options, {
		root: candidate.root,
		env: { ...withoutInheritedOverrides(inheritedOverrides), ...candidate.env },
	});
	if (!run.report) throw new Error(`${name} wrote no report`);
	const { clients, ...report } = run.report;
	return { name, exitCode: run.exitCode ?? run.exitSignal, ...report };
}

await mkdir(directory, { recursive: true });
const results = [];
for (const [index, scenario] of cases.entries()) {
	for (const candidate of alternatingOrder(index)) {
		if (skipsLocalCase(scenario, candidate)) continue;
		const result = await runCandidate(candidate, scenario);
		results.push(result);
		await writeFile(
			path.join(directory, "summary.json"),
			`${JSON.stringify(results, null, 2)}\n`,
		);
		if (result.exitCode !== 0) process.exitCode = 1;
	}
}
