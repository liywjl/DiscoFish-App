import { describe, expect, it } from "vitest";
import { ChannelMap, StreamChannelIndex } from "./channel-map";
import type { ChannelState } from "./state-types";

function channel(id: string, streamIds: string[]): ChannelState {
	return { id, name: id, inputs: [], streamIds, clients: new Set() };
}

describe("StreamChannelIndex", () => {
	it("finds every channel routing a stream", () => {
		const channels = new ChannelMap();
		channels.set("one", channel("one", ["window_1", "window_2"]));
		channels.set("two", channel("two", ["window_1"]));
		const index = new StreamChannelIndex(() => channels);
		expect(index.channelsFor("window_1").map(({ id }) => id)).toEqual([
			"one",
			"two",
		]);
		expect(index.channelsFor("window_3")).toEqual([]);
	});

	it("follows map edits, marked input edits and replaced maps", () => {
		let channels = new ChannelMap();
		const index = new StreamChannelIndex(() => channels);
		const music = channel("music", []);
		channels.set("music", music);
		expect(index.channelsFor("window_1")).toEqual([]);

		music.streamIds.push("window_1");
		channels.markInputsChanged();
		expect(index.channelsFor("window_1")).toEqual([music]);

		channels.delete("music");
		expect(index.channelsFor("window_1")).toEqual([]);

		channels = new ChannelMap();
		channels.set("talk", channel("talk", ["window_1"]));
		expect(index.channelsFor("window_1").map(({ id }) => id)).toEqual(["talk"]);
	});
});
