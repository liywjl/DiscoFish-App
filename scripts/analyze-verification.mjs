#!/usr/bin/env node
import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { analyzeReport } from "./verification/analysis.mjs";

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		endpoint: {
			type: "string",
			default: "http://127.0.0.1:8080/v1/chat/completions",
		},
		model: { type: "string" },
	},
});
if (positionals.length !== 1)
	throw new Error(
		"Usage: pnpm verify:analyze RUN_DIRECTORY --model LOCAL_MODEL",
	);
const directory = path.resolve(positionals[0]);
const input = path.join(directory, "analysis-input.json");
if (statSync(input).size > 64 * 1024)
	throw new Error("Analysis summary exceeds 64 KiB");
const report = JSON.parse(readFileSync(input, "utf8"));
const analysis = await analyzeReport(report, values);
const output = path.join(directory, "analysis.txt");
writeFileSync(output, `${analysis}\n`, { mode: 0o600 });
console.log(`Local model suggestions: ${output}`);
