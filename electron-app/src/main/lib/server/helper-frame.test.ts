import { HelperFrameKind } from "@discofish/protocol";
import { describe, expect, it } from "vitest";
import { decodeHelperFrame } from "./helper-frame";

function frame(header: number[], payloadBytes = 8) {
	const data = Buffer.alloc(header.length * 4 + payloadBytes);
	header.forEach((value, index) => {
		data.writeUInt32LE(value, index * 4);
	});
	return data;
}

describe("decodeHelperFrame", () => {
	it.each([
		[HelperFrameKind.window, [7], "window_7", 8],
		[HelperFrameKind.device, [7, 3], "device_7_3", 12],
		[HelperFrameKind.microphone, [7, 2], "microphone_7_2", 12],
	])("names kind %i frames %s", (kind, ids, streamId, headerBytes) => {
		const data = frame([kind, ...ids]);
		const decoded = decodeHelperFrame(data);
		expect(decoded?.streamId).toBe(streamId);
		expect(decoded?.payload.byteOffset).toBe(data.byteOffset + headerBytes);
		expect(decoded?.payload.byteLength).toBe(8);
	});

	it("rejects unknown kinds", () => {
		expect(decodeHelperFrame(frame([0, 1]))).toBeNull();
		expect(decodeHelperFrame(frame([4, 1]))).toBeNull();
	});

	it("rejects frames that carry no audio after the header", () => {
		expect(decodeHelperFrame(frame([HelperFrameKind.window, 1], 0))).toBeNull();
		expect(
			decodeHelperFrame(frame([HelperFrameKind.device, 1, 3], 0)),
		).toBeNull();
		expect(decodeHelperFrame(Buffer.alloc(4))).toBeNull();
	});
});
