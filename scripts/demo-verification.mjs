#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dashboardFixture } from "./verification/dashboard-fixture.mjs";
import { writeReport } from "./verification/report.mjs";

const output = fileURLToPath(
	new URL("../test-results/verification/dashboard-demo/", import.meta.url),
);
mkdirSync(output, { recursive: true });
writeReport(output, dashboardFixture());
console.log(
	`Design fixture only; not release evidence.\nOpen ${output}index.html or run:\npnpm verify:view ${output}`,
);
