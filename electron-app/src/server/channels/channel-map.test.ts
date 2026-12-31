import { describe, expect, it } from "vitest";
import type { ChannelState } from "../server-state";
import { ChannelMap, StreamChannelIndex } from "./channel-map";

function channel(id: string, streamIds: string[]): ChannelState {
	return { id, name: id, inputs: [], streamIds, clients: new Set() };
}

describe("StreamChannelIndex", () => {
	it("finds every channel routing a stream", () => {
		const channels = new ChannelMap();
		channels.set("one", channel("one", ["app_1", "app_2"]));
		channels.set("two", channel("two", ["app_1"]));
		const index = new StreamChannelIndex(() => channels);
		expect(index.channelsFor("app_1").map(({ id }) => id)).toEqual([
			"one",
			"two",
		]);
		expect(index.channelsFor("app_3")).toEqual([]);
	});

	it("follows map edits, marked input edits and replaced maps", () => {
		let channels = new ChannelMap();
		const index = new StreamChannelIndex(() => channels);
		const music = channel("music", []);
		channels.set("music", music);
		expect(index.channelsFor("app_1")).toEqual([]);

		music.streamIds.push("app_1");
		channels.markInputsChanged();
		expect(index.channelsFor("app_1")).toEqual([music]);

		channels.delete("music");
		expect(index.channelsFor("app_1")).toEqual([]);

		channels = new ChannelMap();
		channels.set("talk", channel("talk", ["app_1"]));
		expect(index.channelsFor("app_1").map(({ id }) => id)).toEqual(["talk"]);
	});
});
