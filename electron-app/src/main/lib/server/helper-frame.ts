import { HelperFrameKind } from "@discofish/protocol";

const KIND_OFFSET = 0;
const SOURCE_ID_OFFSET = 4;
const INPUT_SELECTOR_OFFSET = 8;
const SOURCE_HEADER_BYTES = 8;
const INPUT_HEADER_BYTES = 12;

type FrameLayout = {
	streamPrefix: string;
	headerBytes: number;
};

// App/window frames have an 8-byte kind/id header. Device frames add
// a 4-byte channel-pair id so captures from one device stay distinct.
const FRAME_LAYOUTS = new Map<number, FrameLayout>([
	[
		HelperFrameKind.app,
		{ streamPrefix: "stream", headerBytes: SOURCE_HEADER_BYTES },
	],
	[
		HelperFrameKind.window,
		{ streamPrefix: "window", headerBytes: SOURCE_HEADER_BYTES },
	],
	[
		HelperFrameKind.device,
		{ streamPrefix: "device", headerBytes: INPUT_HEADER_BYTES },
	],
	[
		HelperFrameKind.microphone,
		{ streamPrefix: "microphone", headerBytes: INPUT_HEADER_BYTES },
	],
]);

export type HelperFrame = {
	streamId: string;
	payload: Buffer;
};

function streamIdFor(layout: FrameLayout, data: Buffer): string {
	const sourceId = data.readUInt32LE(SOURCE_ID_OFFSET);
	if (layout.headerBytes === SOURCE_HEADER_BYTES) {
		return `${layout.streamPrefix}_${sourceId}`;
	}
	const inputSelector = data.readUInt32LE(INPUT_SELECTOR_OFFSET);
	return `${layout.streamPrefix}_${sourceId}_${inputSelector}`;
}

export function decodeHelperFrame(data: Buffer): HelperFrame | null {
	if (data.length <= SOURCE_HEADER_BYTES) return null;
	const layout = FRAME_LAYOUTS.get(data.readUInt32LE(KIND_OFFSET));
	if (!layout || data.length <= layout.headerBytes) return null;
	return {
		streamId: streamIdFor(layout, data),
		payload: data.subarray(layout.headerBytes),
	};
}
