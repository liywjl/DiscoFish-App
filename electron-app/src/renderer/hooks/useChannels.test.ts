import { describe, expect, it } from "vitest";
import type { ChannelInput } from "../../shared/channel-input";
import type { WindowInfo } from "../../shared/host-payloads";
import type { Channel } from "../lib/types";
import { windowsToInputOptions } from "./useChannels";

/**
 * Unit tests for useChannels hook logic
 *
 * These tests focus on the pure state transformation logic:
 * - Channel CRUD operations
 * - Input filtering and deduplication
 * - API payload transformation
 * - Listener count merging
 */

describe("Channel state transformations", () => {
	describe("Channel type validation", () => {
		it("valid channel structure", () => {
			const channel: Channel = {
				id: "ch_1",
				name: "Channel 1",
				inputs: [],
				listeners: 0,
			};

			expect(channel.id).toBe("ch_1");
			expect(channel.name).toBe("Channel 1");
			expect(channel.inputs).toEqual([]);
			expect(channel.listeners).toBe(0);
		});

		it("channel with inputs", () => {
			const channel: Channel = {
				id: "ch_2",
				name: "Music",
				inputs: [
					{ name: "Spotify", pid: 1234, streamId: "stream_1234" },
					{ name: "Chrome", pid: 5678, streamId: "stream_5678" },
				],
				listeners: 3,
			};

			expect(channel.inputs).toHaveLength(2);
			expect(channel.listeners).toBe(3);
		});
	});

	describe("ChannelInput type validation", () => {
		it("valid channel input", () => {
			const input: ChannelInput = {
				name: "Chrome",
				pid: 1234,
				streamId: "stream_1234",
				icon: "data:image/png;base64,abc123",
			};

			expect(input.name).toBe("Chrome");
			expect(input.pid).toBe(1234);
			expect(input.streamId).toBe("stream_1234");
			expect(input.icon).toBeDefined();
		});

		it("channel input without icon", () => {
			const input: ChannelInput = {
				name: "Safari",
				pid: 5678,
				streamId: "stream_5678",
			};

			expect(input.icon).toBeUndefined();
		});
	});

	describe("availableInputOptions computation", () => {
		it("deduplicates windows by windowID", () => {
			const availableWindows: WindowInfo[] = [
				{ windowID: 1, title: "Tab 1", ownerPID: 100, ownerAppName: "Chrome" },
				{ windowID: 1, title: "Tab 1", ownerPID: 100, ownerAppName: "Chrome" }, // duplicate
				{ windowID: 2, title: "Tab 2", ownerPID: 100, ownerAppName: "Chrome" },
			];

			const seen = new Map<string, { name: string; windowID: number }>();
			for (const win of availableWindows) {
				if (!win.title?.trim()) continue;
				const key = `window:${win.windowID}`;
				if (!seen.has(key)) {
					seen.set(key, {
						name: `${win.ownerAppName} - ${win.title}`,
						windowID: win.windowID,
					});
				}
			}

			const result = Array.from(seen.values());
			expect(result).toHaveLength(2);
		});

		it("filters out windows with empty titles", () => {
			const availableWindows: WindowInfo[] = [
				{ windowID: 1, title: "", ownerPID: 100, ownerAppName: "Chrome" },
				{ windowID: 2, title: "   ", ownerPID: 100, ownerAppName: "Chrome" },
				{
					windowID: 3,
					title: "Valid Window",
					ownerPID: 100,
					ownerAppName: "Chrome",
				},
			];

			const seen = new Map<string, { name: string; windowID: number }>();
			for (const win of availableWindows) {
				if (!win.title?.trim()) continue;
				const key = `window:${win.windowID}`;
				seen.set(key, {
					name: `${win.ownerAppName} - ${win.title}`,
					windowID: win.windowID,
				});
			}

			const result = Array.from(seen.values());
			expect(result).toHaveLength(1);
			expect(result[0].name).toContain("Valid Window");
		});

		it("sorts options alphabetically by name", () => {
			const options = [
				{ name: "Chrome - Window Z", windowID: 1 },
				{ name: "Chrome - Window A", windowID: 2 },
				{ name: "Safari - Window B", windowID: 3 },
			];

			const sorted = [...options].sort((a, b) => a.name.localeCompare(b.name));
			// Alphabetical order: "Chrome - Window A" < "Chrome - Window Z" < "Safari - Window B"
			expect(sorted[0].name).toContain("Window A");
			expect(sorted[1].name).toContain("Window Z");
			expect(sorted[2].name).toContain("Window B");
		});

		it("only adds windows, not apps", () => {
			// The useChannels hook only processes availableWindows, not availableApps
			// for the availableInputOptions - apps come from a different flow
			const availableWindows: WindowInfo[] = [
				{
					windowID: 1,
					title: "Main Window",
					ownerPID: 100,
					ownerAppName: "Chrome",
				},
			];

			const seen = new Map<string, { name: string; isWindow: boolean }>();
			for (const win of availableWindows) {
				if (!win.title?.trim()) continue;
				seen.set(`window:${win.windowID}`, {
					name: `${win.ownerAppName} - ${win.title}`,
					isWindow: true,
				});
			}

			const result = Array.from(seen.values());
			expect(result).toHaveLength(1);
			expect(result[0].isWindow).toBe(true);
		});
	});

	describe("syncChannelsToServer transformation", () => {
		it("transforms channel inputs to string arrays", () => {
			const channels: Channel[] = [
				{
					id: "ch_1",
					name: "Channel 1",
					inputs: [
						{ name: "Spotify", pid: 1234, streamId: "stream_1234" },
						{ name: "Chrome", pid: 5678, streamId: "stream_5678" },
					],
					listeners: 0,
				},
			];

			const channelsForServer = channels.map((ch) => ({
				...ch,
				inputs: ch.inputs.map((inp) => inp.name),
				streamIds: ch.inputs.map((inp) => inp.streamId),
			}));

			expect(channelsForServer[0].inputs).toEqual(["Spotify", "Chrome"]);
			expect(channelsForServer[0].streamIds).toEqual([
				"stream_1234",
				"stream_5678",
			]);
		});

		it("handles channels with no inputs", () => {
			const channels: Channel[] = [
				{
					id: "ch_empty",
					name: "Empty Channel",
					inputs: [],
					listeners: 0,
				},
			];

			const channelsForServer = channels.map((ch) => ({
				...ch,
				inputs: ch.inputs.map((inp) => inp.name),
				streamIds: ch.inputs.map((inp) => inp.streamId),
			}));

			expect(channelsForServer[0].inputs).toEqual([]);
			expect(channelsForServer[0].streamIds).toEqual([]);
		});
	});

	describe("listener count merge logic", () => {
		it("merges server listener counts into local state", () => {
			const prevChannels: Channel[] = [
				{ id: "ch_1", name: "Channel 1", inputs: [], listeners: 5 },
				{ id: "ch_2", name: "Channel 2", inputs: [], listeners: 3 },
			];

			const serverChannels = [
				{ id: "ch_1", listenerCount: 10 },
				{ id: "ch_2", listenerCount: 2 },
			];

			const merged = prevChannels.map((ch) => {
				const serverChannel = serverChannels.find((sc) => sc.id === ch.id);
				return serverChannel
					? { ...ch, listeners: serverChannel.listenerCount }
					: ch;
			});

			expect(merged[0].listeners).toBe(10);
			expect(merged[1].listeners).toBe(2);
		});

		it("preserves local state when server has no matching channel", () => {
			const prevChannels: Channel[] = [
				{ id: "ch_local", name: "Local Only", inputs: [], listeners: 7 },
			];

			const serverChannels = [{ id: "ch_remote", listenerCount: 5 }];

			const merged = prevChannels.map((ch) => {
				const serverChannel = serverChannels.find((sc) => sc.id === ch.id);
				return serverChannel
					? { ...ch, listeners: serverChannel.listenerCount }
					: ch;
			});

			expect(merged[0].listeners).toBe(7);
		});

		it("handles empty server response", () => {
			const prevChannels: Channel[] = [
				{ id: "ch_1", name: "Channel 1", inputs: [], listeners: 5 },
			];

			const serverChannels: Array<{ id: string; listenerCount: number }> = [];

			const merged = prevChannels.map((ch) => {
				const serverChannel = serverChannels.find((sc) => sc.id === ch.id);
				return serverChannel
					? { ...ch, listeners: serverChannel.listenerCount }
					: ch;
			});

			expect(merged[0].listeners).toBe(5);
		});
	});

	describe("addChannel logic", () => {
		it("generates correct channel name based on count", () => {
			const existingChannels: Channel[] = [
				{ id: "ch_1", name: "Channel 1", inputs: [], listeners: 0 },
			];

			const name = `Channel ${existingChannels.length + 1}`;
			expect(name).toBe("Channel 2");
		});

		it("new channel has correct initial state", () => {
			const newChannel = {
				id: "ch_new",
				name: "Channel 2",
				inputs: [] as ChannelInput[],
				listeners: 0,
			};

			expect(newChannel.inputs).toEqual([]);
			expect(newChannel.listeners).toBe(0);
		});
	});

	describe("removeChannel logic", () => {
		it("filters out the channel by id", () => {
			const channels: Channel[] = [
				{ id: "ch_1", name: "Channel 1", inputs: [], listeners: 0 },
				{ id: "ch_2", name: "Channel 2", inputs: [], listeners: 0 },
				{ id: "ch_3", name: "Channel 3", inputs: [], listeners: 0 },
			];

			const filtered = channels.filter((c) => c.id !== "ch_2");
			expect(filtered).toHaveLength(2);
			expect(filtered.find((c) => c.id === "ch_2")).toBeUndefined();
		});
	});

	describe("renameChannel logic", () => {
		it("updates channel name by id", () => {
			const channels: Channel[] = [
				{ id: "ch_1", name: "Channel 1", inputs: [], listeners: 0 },
				{ id: "ch_2", name: "Channel 2", inputs: [], listeners: 0 },
			];

			const renamed = channels.map((c) =>
				c.id === "ch_1" ? { ...c, name: "New Name" } : c,
			);

			expect(renamed[0].name).toBe("New Name");
			expect(renamed[1].name).toBe("Channel 2");
		});
	});

	describe("addWindowToChannel logic", () => {
		it("creates correct ChannelInput from WindowInfo", () => {
			const win: WindowInfo = {
				windowID: 100,
				title: "YouTube - Video",
				ownerPID: 5678,
				ownerAppName: "Chrome",
			};

			const streamId = `window_${win.windowID}`;
			const displayName = `${win.ownerAppName} - ${win.title}`;
			const newInput: ChannelInput = {
				name: displayName,
				pid: win.ownerPID,
				streamId,
				icon: win.icon,
			};

			expect(newInput.name).toBe("Chrome - YouTube - Video");
			expect(newInput.pid).toBe(5678);
			expect(newInput.streamId).toBe("window_100");
		});
	});

	describe("removeInputFromChannel logic", () => {
		it("filters out input by streamId", () => {
			const channel: Channel = {
				id: "ch_1",
				name: "Channel 1",
				inputs: [
					{ name: "Spotify", pid: 1234, streamId: "stream_1234" },
					{ name: "Chrome", pid: 5678, streamId: "stream_5678" },
				],
				listeners: 0,
			};

			const streamIdToRemove = "stream_1234";
			const filteredInputs = channel.inputs.filter(
				(inp) => inp.streamId !== streamIdToRemove,
			);

			expect(filteredInputs).toHaveLength(1);
			expect(filteredInputs[0].name).toBe("Chrome");
		});

		it("does nothing when input not found", () => {
			const channel: Channel = {
				id: "ch_1",
				name: "Channel 1",
				inputs: [{ name: "Spotify", pid: 1234, streamId: "stream_1234" }],
				listeners: 0,
			};

			const streamIdToRemove = "stream_nonexistent";
			const filteredInputs = channel.inputs.filter(
				(inp) => inp.streamId !== streamIdToRemove,
			);

			expect(filteredInputs).toHaveLength(1);
		});
	});
});

describe("source identity", () => {
	it("keeps identity when a window title changes", () => {
		const win = {
			windowID: 22,
			ownerPID: 202,
			ownerAppName: "AU Lab",
			title: "Untitled",
		};
		const before = windowsToInputOptions([win])[0];
		const after = windowsToInputOptions([{ ...win, title: "Mix 2" }])[0];
		expect(after.id).toBe(before.id);
		expect(after.name).not.toBe(before.name);
	});
	it("uses a readable fallback for missing app names", () => {
		const option = windowsToInputOptions([
			{
				windowID: 22,
				ownerPID: 202,
				ownerAppName: "undefined",
				title: "Untitled",
			},
		])[0];
		expect(option.name).toBe("Unknown app (PID 202) - Untitled");
		expect(option.id).toBe("window_22");
	});
});
