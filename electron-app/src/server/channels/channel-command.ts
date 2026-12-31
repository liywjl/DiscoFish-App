import { z } from "zod";
import {
	getChannelTheme,
	randomChannelTheme,
} from "../../shared/channel-themes";
import type { ChannelState } from "../server-state";

const id = z.string().min(1).max(128);
const name = z.string().trim().min(1).max(120);
const channelCommandSchema = z.discriminatedUnion("action", [
	z.object({ action: z.literal("initialize") }).strict(),
	z.object({ action: z.literal("create"), id, name }).strict(),
	z
		.object({
			action: z.literal("update"),
			id,
			name: name.optional(),
			theme: z.string().optional(),
		})
		.strict(),
	z.object({ action: z.literal("remove"), id }).strict(),
]);

type Channels = Map<string, ChannelState>;
type ChannelCommand = z.infer<typeof channelCommandSchema>;
type UpdateCommand = Extract<ChannelCommand, { action: "update" }>;

function createChannel(channels: Channels, id: string, name: string) {
	const existing = channels.get(id);
	if (existing?.name === name) return;
	if (existing)
		throw new Error("Channel ID already exists with a different name.");
	const theme = randomChannelTheme([...channels.values()]);
	channels.set(id, {
		id,
		name,
		theme: theme.id,
		inputs: [],
		clients: new Set(),
	});
}

function updateChannel(channels: Channels, { id, name, theme }: UpdateCommand) {
	const channel = channels.get(id);
	if (!channel)
		throw new Error("Channel no longer exists. List channels again.");
	const chosenTheme = getChannelTheme(theme ?? channel.theme);
	if (!chosenTheme) throw new Error("Choose a supported channel theme.");
	channel.name = name ?? channel.name;
	channel.theme = chosenTheme.id;
}

function removeChannel(channels: Channels, id: string) {
	const removed = channels.get(id);
	channels.delete(id);
	return removed;
}

export function applyChannelCommand(
	channels: Channels,
	input: unknown,
): { removed?: ChannelState } {
	const command = channelCommandSchema.parse(input);
	switch (command.action) {
		case "initialize":
			if (channels.size === 0) createChannel(channels, "default", "Channel 1");
			return {};
		case "create":
			createChannel(channels, command.id, command.name);
			return {};
		case "update":
			updateChannel(channels, command);
			return {};
		case "remove":
			return { removed: removeChannel(channels, command.id) };
	}
}
