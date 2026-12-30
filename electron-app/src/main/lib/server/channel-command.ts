import { z } from "zod";
import { randomChannelTheme } from "../../../shared/channel-themes";
import type { ChannelState } from "./state-types";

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
			color: z.string().optional(),
			theme: z.string().nullable().optional(),
		})
		.strict(),
	z.object({ action: z.literal("remove"), id }).strict(),
]);

export function applyChannelCommand(
	current: Map<string, ChannelState>,
	input: unknown,
) {
	const command = channelCommandSchema.parse(input);
	const channels = [...current.values()];
	if (command.action === "initialize") {
		if (!channels.length) {
			const theme = randomChannelTheme();
			return [
				{
					id: "default",
					name: "Channel 1",
					theme: theme.id,
					color: theme.ink,
					inputs: [],
					streamIds: [],
					inputDetails: [],
				},
			];
		}
		return channels.map((channel) => {
			if (channel.theme !== undefined) return channel;
			const theme = randomChannelTheme(channels);
			return { ...channel, theme: theme.id, color: theme.ink };
		});
	}
	const existing = current.get(command.id);
	if (command.action === "create") {
		if (existing) {
			if (existing.name !== command.name)
				throw new Error("Channel ID already exists with a different name.");
			return channels;
		}
		const theme = randomChannelTheme(channels);
		return [
			...channels,
			{
				id: command.id,
				name: command.name,
				theme: theme.id,
				color: theme.ink,
				inputs: [],
				streamIds: [],
				inputDetails: [],
			},
		];
	}
	if (command.action === "remove")
		return channels.filter((channel) => channel.id !== command.id);
	if (!existing)
		throw new Error("Channel no longer exists. List channels again.");
	return channels.map((channel) =>
		channel.id === command.id ? { ...channel, ...command } : channel,
	);
}
