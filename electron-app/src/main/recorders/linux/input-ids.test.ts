// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
	decodeInput,
	encodeStreamId,
	MAX_STREAM_SERIAL,
	SYSTEM_AUDIO_ID,
} from "./input-ids";

describe("input id namespacing", () => {
	it("round-trips a stream serial", () => {
		expect(decodeInput(encodeStreamId(250))).toEqual({
			kind: "stream",
			serial: 250,
		});
	});

	it("reads a bare pid as an app", () => {
		expect(decodeInput(9313)).toEqual({ kind: "app", pid: 9313 });
	});

	it("recognises system audio", () => {
		expect(decodeInput(SYSTEM_AUDIO_ID)).toEqual({ kind: "system" });
	});

	it("keeps a pid and an identical serial apart", () => {
		// Pids and serials are both small integers, so 250 is plausible as either.
		// Without the flag these would route to the same capture.
		expect(decodeInput(250)).toEqual({ kind: "app", pid: 250 });
		expect(decodeInput(encodeStreamId(250))).toEqual({
			kind: "stream",
			serial: 250,
		});
		expect(encodeStreamId(250)).not.toBe(250);
	});

	it("never lets a legal serial encode to the system id", () => {
		// 0x7FFFFFFF would collide, which is why the cap excludes it.
		expect(encodeStreamId(MAX_STREAM_SERIAL)).not.toBe(SYSTEM_AUDIO_ID);
		expect(encodeStreamId(0x7fffffff)).toBe(SYSTEM_AUDIO_ID);
	});

	it("stays inside u32 for the largest allowed serial", () => {
		const id = encodeStreamId(MAX_STREAM_SERIAL);
		expect(id).toBeGreaterThan(0);
		expect(id).toBeLessThanOrEqual(0xffffffff);
		expect(Number.isInteger(id)).toBe(true);
	});

	it("survives the round trip for boundary serials", () => {
		for (const serial of [0, 1, 57, 4242, MAX_STREAM_SERIAL]) {
			expect(decodeInput(encodeStreamId(serial))).toEqual({
				kind: "stream",
				serial,
			});
		}
	});
});
