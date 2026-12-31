import { expect, it } from "vitest";
import type { ChannelInput } from "../../shared/channel-input";
import type { ChannelState } from "../server-state";
import {
	channelsWithInput,
	removeInput,
	saveInput,
	streamIdsOf,
} from "./channel-inputs";

const player: ChannelInput = { streamId: "app_1", name: "Player", pid: 4 };
const browser: ChannelInput = { streamId: "app_2", name: "Browser", pid: 5 };

function channel(id: string, inputs: ChannelInput[] = []): ChannelState {
	return { id, name: id, theme: "jelly", inputs, clients: new Set() };
}

it("finds every channel an input plays on", () => {
	const both = channel("both", [player, browser]);
	const one = channel("one", [player]);
	const channels = new Map([
		["both", both],
		["one", one],
	]);

	expect(channelsWithInput(channels, "app_1")).toEqual([both, one]);
	expect(channelsWithInput(channels, "app_2")).toEqual([both]);
	expect(channelsWithInput(channels, "app_3")).toEqual([]);
});

it("updates an input it already has without moving it", () => {
	const music = channel("music", [player, browser]);

	saveInput(music, { ...player, name: "Renamed" });

	expect(music.inputs).toEqual([{ ...player, name: "Renamed" }, browser]);
});

it("adds a new input after the others", () => {
	const music = channel("music", [player]);

	saveInput(music, browser);

	expect(streamIdsOf(music)).toEqual(["app_1", "app_2"]);
});

it("removes only the chosen input", () => {
	const music = channel("music", [player, browser]);

	removeInput(music, "app_1");

	expect(music.inputs).toEqual([browser]);
});
