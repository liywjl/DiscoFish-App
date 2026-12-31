#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	parseSupportReport,
	SUPPORT_REPORT_LIMIT,
	serializeSupportReport,
} from "@discofish/protocol";
import { describeSupportReport } from "./verification/support-reports.mjs";

const files = process.argv.slice(2);
if (files.length < 1 || files.length > 20)
	throw new Error(
		"Usage: pnpm verify:import REPORT.json [REPORT.json ...] (maximum 20 files, no archives)",
	);
const reports = files.map((filename) => {
	const stat = statSync(filename);
	if (!stat.isFile() || stat.size > SUPPORT_REPORT_LIMIT)
		throw new Error("Each report must be a JSON file no larger than 256 KiB");
	return parseSupportReport(readFileSync(filename, "utf8"));
});
if (new Set(reports.map((report) => report.reportId)).size !== reports.length)
	throw new Error("Duplicate report IDs; import each report once");
const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(
	root,
	"test-results",
	"support",
	`${Date.now()}-${randomUUID().slice(0, 8)}`,
);
mkdirSync(output, { recursive: true, mode: 0o700 });
for (const [index, report] of reports.entries())
	writeFileSync(
		path.join(output, `report-${index + 1}.json`),
		serializeSupportReport(report),
		{ mode: 0o600 },
	);
console.log(reports.map(describeSupportReport).join("\n\n"));
console.log(
	`\nImported ${reports.length} reports to ${output}. Nothing was uploaded.`,
);
