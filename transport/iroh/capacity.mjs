import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
	repositoryRoot,
	runScenario,
	withoutInheritedOverrides,
} from "../../scripts/capacity/run-scenario.mjs";

const baseline = path.resolve(process.argv[2] ?? "../discofish-baseline");
const baselineBuildRoot = path.join(baseline, "electron-app/dist/main");
const output = path.resolve(
	process.argv[3] ?? "transport/iroh/results/capacity",
);
const scenarios = [
	{ scenario: "steady", duration: 60 },
	{ scenario: "disruption", duration: 45 },
	{ scenario: "steady", duration: 180 },
];
const git = (cwd, ...args) =>
	execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function provenance() {
	return {
		baseline: git(baseline, "rev-parse", "HEAD"),
		candidate: git(repositoryRoot, "rev-parse", "HEAD"),
		candidateDirty: !!git(repositoryRoot, "status", "--porcelain"),
		baselineAdmissionOverride: 600,
		baselineBuildRoot,
		inputs:
			"Six channels, three independent synthetic stereo inputs each, one selected channel per listener",
		irohWorkers: 1,
	};
}

function candidateEnv(candidate) {
	const env = withoutInheritedOverrides([
		"DISCOFISH_AUDIO_PROCESSOR",
		"DISCOFISH_HOST_BUILD_ROOT",
		"DISCOFISH_IROH_BINARY",
	]);
	env.DISCOFISH_IROH_THREADS = "1";
	if (candidate === "baseline")
		env.DISCOFISH_HOST_BUILD_ROOT = baselineBuildRoot;
	return env;
}

async function runCandidate(candidate, scenario) {
	const name = `${candidate}-${scenario.scenario}-${scenario.duration}`;
	const isBaseline = candidate === "baseline";
	const options = {
		clients: 600,
		channels: 6,
		inputs: 3,
		codec: "opus",
		...scenario,
		transport: isBaseline ? "p2p" : "iroh",
		admission: isBaseline ? 600 : 0,
		report: path.join(output, `${name}.json`),
	};
	console.log(`Running ${name}`);
	const run = await runScenario(options, { env: candidateEnv(candidate) });
	if (!run.report) throw new Error(`${name} wrote no report`);
	const { clients, ...result } = run.report;
	return { name, exitCode: run.exitCode ?? run.exitSignal, ...result };
}

await mkdir(output, { recursive: true });
await writeFile(
	path.join(output, "provenance.json"),
	JSON.stringify(provenance(), null, 2),
);
const results = [];
for (const [index, scenario] of scenarios.entries()) {
	const order = index % 2 ? ["iroh", "baseline"] : ["baseline", "iroh"];
	for (const candidate of order) {
		const result = await runCandidate(candidate, scenario);
		results.push(result);
		await writeFile(
			path.join(output, "summary.json"),
			JSON.stringify(results, null, 2),
		);
		if (result.exitCode !== 0) process.exitCode = 1;
	}
}
