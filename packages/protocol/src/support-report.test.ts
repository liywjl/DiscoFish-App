import assert from "node:assert/strict";
import { it } from "node:test";
import { createDiagnostics } from "./diagnostic-events.ts";
import {
	createSupportReport,
	parseSupportReport,
	SUPPORT_REPORT_LIMIT,
	sanitizeSource,
	serializeSupportReport,
} from "./support-report.ts";

it("retains numeric diagnostic detail while stripping unexpected fields and secrets", () => {
	const diagnostics = createDiagnostics();
	diagnostics.record("output.play-failed", {
		reason: 1,
		message: "secret",
		url: "http://private",
	});
	const source = sanitizeSource({
		role: "listener",
		availability: "available",
		token: "secret-token",
		environment: {
			appVersion: "1.0.6",
			platform: "linux",
			runtime: "chromium",
			runtimeVersion: "145",
			deviceName: "private-device",
			url: "http://private",
		},
		snapshot: {
			...diagnostics.snapshot(),
			secret: "private-secret",
			events: [
				...diagnostics.snapshot().events,
				{
					name: "private-error",
					sequence: 2,
					elapsedMs: 1,
					values: { secret: "private-data" },
				},
			],
		},
	});
	const report = createSupportReport([source], "no-audio");
	const text = serializeSupportReport(report);
	assert.doesNotMatch(text, /private|secret|token|http/);
	assert.deepEqual(
		parseSupportReport(text).sources[0].snapshot?.events[0].values,
		{ reason: 1 },
	);
	assert.equal(
		parseSupportReport(text).sources[0].environment?.osVersion,
		"unknown",
	);
});
it("rejects oversized, incompatible, duplicate and invalid reports", () => {
	const report = createSupportReport([
		{ role: "host", availability: "unavailable" },
	]);
	assert.throws(
		() => parseSupportReport("x".repeat(SUPPORT_REPORT_LIMIT + 1)),
		/256 KiB/,
	);
	for (const change of [
		{ schemaVersion: 2 },
		{ reportId: "../escape" },
		{ createdAt: "bad" },
		{ symptom: "<script>" },
		{ sources: [...report.sources, ...report.sources] },
		{ sources: [{ role: "host", availability: "available" }] },
		{ sources: [{ role: ["host"], availability: "unavailable" }] },
	])
		assert.throws(() =>
			parseSupportReport(JSON.stringify({ ...report, ...change })),
		);
	assert.throws(() => parseSupportReport("PK\u0003\u0004archive"));
});
it("bounds retained events and preserves explicit unavailable sources", () => {
	const recorder = createDiagnostics(300);
	for (let index = 0; index < 300; index++)
		recorder.record("transport.connected");
	const source = sanitizeSource({
		role: "listener",
		availability: "available",
		snapshot: recorder.snapshot(),
	});
	assert.equal(source.snapshot?.events.length, 256);
	assert.equal(source.snapshot?.evicted, 44);
	const report = createSupportReport([
		source,
		{ role: "host", availability: "unavailable" },
	]);
	assert.ok(serializeSupportReport(report).length < SUPPORT_REPORT_LIMIT);
	assert.equal(report.sources[1].snapshot, undefined);
});

it("rejects invalid numeric evidence instead of turning it into zero", () => {
	const snapshot = createDiagnostics().snapshot();
	assert.throws(
		() =>
			sanitizeSource({
				role: "listener",
				availability: "available",
				snapshot: { ...snapshot, elapsedMs: "unknown" },
			}),
		/measurement/,
	);
});
