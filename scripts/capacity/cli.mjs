#!/usr/bin/env node
import { runCapacityTest } from "./capacity-test.mjs";
import { reportFailure } from "./failure.mjs";
import { parseCapacityOptions } from "./options.mjs";

try {
	await runCapacityTest(parseCapacityOptions(process.argv.slice(2)));
} catch (error) {
	reportFailure(error);
}
