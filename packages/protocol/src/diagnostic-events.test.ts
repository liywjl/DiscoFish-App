import assert from "node:assert/strict";
import { it } from "node:test";
import { createDiagnostics, type DiagnosticName } from "./diagnostic-events.ts";

it("exports only known events with finite numeric or boolean measurements", () => {
	const diagnostics = createDiagnostics();
	diagnostics.record("audio.sample", {
		packets: 4,
		underruns: "secret",
		driftMs: Infinity,
		url: "http://private/?token=secret",
		audio: new Float32Array([1]),
	});
	diagnostics.record("private-code" as DiagnosticName);
	diagnostics.record("__proto__" as DiagnosticName);
	assert.equal(diagnostics.snapshot().events.length, 1);
	assert.deepEqual(diagnostics.snapshot().events[0].values, { packets: 4 });
	assert.doesNotMatch(JSON.stringify(diagnostics.snapshot()), /secret/);
});

it("bounds retention, counts suppressed events and returns detached snapshots", () => {
	let clock = 0;
	const diagnostics = createDiagnostics(2, () => clock);
	diagnostics.record("transport.connecting");
	diagnostics.record("audio.sample", { packets: 1 }, 1000);
	clock = 100;
	diagnostics.record("audio.sample", { packets: 2 }, 1000);
	clock = 1000;
	diagnostics.record("audio.sample", { packets: 3 }, 1000);
	const snapshot = diagnostics.snapshot();
	assert.equal(snapshot.evicted, 1);
	assert.equal(snapshot.suppressed, 1);
	assert.deepEqual(snapshot.counts, {
		"transport.connecting": 1,
		"audio.sample": 3,
	});
	assert.deepEqual(
		snapshot.events.map((event) => event.sequence),
		[2, 3],
	);
	snapshot.events[1].values.packets = 99;
	assert.equal(diagnostics.snapshot().events[1].values.packets, 3);
});
