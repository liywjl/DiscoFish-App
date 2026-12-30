import assert from "node:assert/strict";
import test from "node:test";
import {
	encodeDiagnostic,
	encodeError,
	encodeReady,
	parseDiagnostic,
	parseReady,
} from "./worklet-messages.mjs";

test("ready messages round-trip the bridge port", () => {
	assert.deepEqual(parseReady(encodeReady(54321)), { port: 54321 });
});

test("malformed ready messages are rejected instead of throwing", () => {
	for (const text of [
		"",
		"not json",
		"null",
		"42",
		"{}",
		JSON.stringify({ port: "54321" }),
		JSON.stringify({ port: 0 }),
		JSON.stringify({ port: 65536 }),
		JSON.stringify({ port: 80.5 }),
	]) {
		assert.equal(parseReady(text), null, text);
	}
});

test("diagnostic messages round-trip the event name and values", () => {
	const text = encodeDiagnostic("bridge.connected", { connections: 2 });
	assert.deepEqual(parseDiagnostic(text), {
		name: "bridge.connected",
		values: { connections: 2 },
	});
});

test("malformed diagnostic messages are rejected instead of throwing", () => {
	for (const text of [
		"not json",
		"null",
		JSON.stringify({ values: {} }),
		JSON.stringify({ name: 1, values: {} }),
		JSON.stringify({ name: "bridge.connected" }),
		JSON.stringify({ name: "bridge.connected", values: null }),
		JSON.stringify({ name: "bridge.connected", values: "2" }),
	]) {
		assert.equal(parseDiagnostic(text), null, text);
	}
});

test("errors are sent as their message, falling back to the thrown value", () => {
	assert.equal(encodeError(new Error("ADDON_NOT_FOUND")), "ADDON_NOT_FOUND");
	assert.equal(encodeError("plain failure"), "plain failure");
	assert.equal(encodeError(undefined), "undefined");
});
