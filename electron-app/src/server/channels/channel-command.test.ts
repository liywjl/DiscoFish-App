import { expect, it } from "vitest";
import type { ChannelState } from "../server-state";
import { applyChannelCommand } from "./channel-command";

function channelsNamed(...names: string[]) {
	const channels = new Map<string, ChannelState>();
	for (const name of names)
		applyChannelCommand(channels, { action: "create", id: name, name });
	return channels;
}

it("starts an empty host with one channel", () => {
	const channels = new Map<string, ChannelState>();

	applyChannelCommand(channels, { action: "initialize" });

	expect([...channels.values()].map(({ name }) => name)).toEqual(["Channel 1"]);
});

it("leaves existing channels alone when starting", () => {
	const channels = channelsNamed("red");

	applyChannelCommand(channels, { action: "initialize" });

	expect([...channels.keys()]).toEqual(["red"]);
});

it("gives each new channel a theme no other channel has", () => {
	const channels = channelsNamed("red", "blue", "green");

	const themes = [...channels.values()].map(({ theme }) => theme);
	expect(new Set(themes).size).toBe(3);
});

it("accepts a repeated create, but not under another name", () => {
	const channels = channelsNamed("red");
	const red = channels.get("red");

	applyChannelCommand(channels, { action: "create", id: "red", name: "red" });
	expect(channels.get("red")).toBe(red);
	expect(() =>
		applyChannelCommand(channels, { action: "create", id: "red", name: "Red" }),
	).toThrow("different name");
});

it("renames a channel and keeps its theme, inputs and listeners", () => {
	const channels = channelsNamed("red");
	const before = { ...channels.get("red") };

	applyChannelCommand(channels, { action: "update", id: "red", name: "Party" });

	expect(channels.get("red")).toEqual({ ...before, name: "Party" });
	expect(channels.get("red")?.clients).toBe(before.clients);
});

it("changes a theme", () => {
	const channels = channelsNamed("red");

	applyChannelCommand(channels, { action: "update", id: "red", theme: "moon" });

	expect(channels.get("red")?.theme).toBe("moon");
});

it("refuses an unknown theme and changes nothing", () => {
	const channels = channelsNamed("red");
	const before = { ...channels.get("red") };

	expect(() =>
		applyChannelCommand(channels, {
			action: "update",
			id: "red",
			name: "Party",
			theme: "url(https://invalid)",
		}),
	).toThrow("supported channel theme");
	expect(channels.get("red")).toEqual(before);
});

it("refuses to change a channel that is gone", () => {
	expect(() =>
		applyChannelCommand(new Map(), {
			action: "update",
			id: "red",
			name: "Red",
		}),
	).toThrow("no longer exists");
});

it("hands back the channel it removed", () => {
	const channels = channelsNamed("red", "blue");
	const red = channels.get("red");

	const { removed } = applyChannelCommand(channels, {
		action: "remove",
		id: "red",
	});

	expect(removed).toBe(red);
	expect([...channels.keys()]).toEqual(["blue"]);
});
