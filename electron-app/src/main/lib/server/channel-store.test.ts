import { describe, expect, it, vi } from "vitest";
import { ChannelMap } from "./channel-map";
import {
	addChannelInput,
	applyChannelDiff,
	diffChannels,
	normalizeChannel,
	readChannelList,
	rememberInput,
	removeChannelInput,
} from "./channel-store";
import type { ChannelState } from "./state-types";

function channel(id: string, streamIds: string[] = []): ChannelState {
	return { id, name: id, inputs: [], streamIds, clients: new Set() };
}

function channelMap(...channels: ChannelState[]): ChannelMap {
	const map = new ChannelMap();
	for (const item of channels) map.set(item.id, item);
	return map;
}

describe("readChannelList", () => {
	it.each([
		["a missing list", undefined, "Missing channels array"],
		["a non-object entry", [null], "Missing channels array"],
		["an unknown colour", [{ id: "a", color: "red" }], "colour"],
		["an unknown theme", [{ id: "a", theme: "nope" }], "theme"],
		["an empty id", [{ id: "" }], "unique, non-empty id"],
		["duplicate ids", [{ id: "a" }, { id: "a" }], "unique, non-empty id"],
	])("rejects %s", (_case, channels, problem) => {
		expect(readChannelList(channels, new ChannelMap()).problem).toContain(
			problem,
		);
	});

	it("keeps listeners and saved inputs of channels that already exist", () => {
		const existing = channel("a", ["window_1"]);
		existing.inputDetails = [{ streamId: "window_1", name: "Music", pid: 1 }];
		const reading = readChannelList(
			[{ id: "a", name: "Renamed", streamIds: ["window_1"] }],
			channelMap(existing),
		);
		const next = reading.problem ? undefined : reading.channels.get("a");
		expect(next?.clients).toBe(existing.clients);
		expect(next?.inputDetails).toEqual(existing.inputDetails);
		expect(next?.name).toBe("Renamed");
	});
});

describe("normalizeChannel", () => {
	it("keeps only well-formed input details for routed streams", () => {
		const normalized = normalizeChannel(
			{
				id: "a",
				streamIds: ["device_1_3", "microphone_1_1"],
				inputDetails: [
					{
						streamId: "device_1_3",
						name: "Interface",
						pid: "x",
						source: { kind: "device", deviceUID: "usb", firstChannel: 3 },
					},
					{
						streamId: "microphone_1_1",
						name: "Mic",
						source: { kind: "microphone", deviceUID: "usb", channel: "one" },
					},
					{ streamId: "window_9", name: "Gone" },
				],
			},
			undefined,
			0,
		);
		expect(normalized.inputDetails).toEqual([
			{
				streamId: "device_1_3",
				name: "Interface",
				pid: 0,
				source: { kind: "device", deviceUID: "usb", firstChannel: 3 },
				sourceId: undefined,
				icon: undefined,
			},
			{
				streamId: "microphone_1_1",
				name: "Mic",
				pid: 0,
				source: undefined,
				sourceId: undefined,
				icon: undefined,
			},
		]);
	});
});

describe("diffChannels", () => {
	it("reports removed channels and every previous stream", () => {
		const previous = channelMap(
			channel("kept", ["window_1"]),
			channel("rerouted", ["window_2"]),
			channel("removed", ["window_3"]),
		);
		const next = channelMap(
			channel("kept", ["window_1"]),
			channel("rerouted", ["window_2", "window_4"]),
		);
		const diff = diffChannels(previous, next);
		expect(diff.removed.map(({ id }) => id)).toEqual(["removed"]);
		expect(diff.previousStreamIds).toEqual([
			"window_1",
			"window_2",
			"window_3",
		]);
	});

	it("drives each effect from the diff", () => {
		const removed = channel("removed", ["window_3"]);
		const effects = {
			stopCaptureIfUnused: vi.fn(),
			retireChannel: vi.fn(),
			pruneMixers: vi.fn(),
		};
		applyChannelDiff(
			{ removed: [removed], previousStreamIds: ["window_3"] },
			effects,
		);
		expect(effects.stopCaptureIfUnused).toHaveBeenCalledWith("window_3");
		expect(effects.retireChannel).toHaveBeenCalledWith(removed);
		expect(effects.pruneMixers).toHaveBeenCalledOnce();
	});
});

describe("channel inputs", () => {
	it("adds, names and removes inputs while marking the routing revision", () => {
		const music = channel("music");
		const channels = channelMap(music);
		const revision = channels.revision;
		expect(addChannelInput(channels, music, "window_1")).toBe(true);
		expect(addChannelInput(channels, music, "window_1")).toBe(false);
		rememberInput(music, { streamId: "window_1", name: "Player", pid: 4 });
		expect(music.inputs).toEqual(["Player"]);
		removeChannelInput(channels, music, "window_1");
		expect(music.streamIds).toEqual([]);
		expect(music.inputDetails).toEqual([]);
		expect(channels.revision).toBeGreaterThan(revision);
	});
});
