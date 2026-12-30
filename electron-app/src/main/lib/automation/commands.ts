import { z } from "zod";
import { SOURCE_KINDS, type SourceKind } from "../capture/backend";
import { createHostApiClient, HostApiError } from "../host-api-client";
import type { WindowInfo } from "../types";

const id = z.string().min(1).max(128);
const name = z.string().trim().min(1).max(120);
const empty = z.object({}).strict();
export const commands = {
	status: {
		description:
			"Inspect the running session, capture connections and audio levels.",
		schema: empty,
		readOnly: true,
	},
	capabilities: {
		description: "Discover commands and platform support.",
		schema: empty,
		readOnly: true,
	},
	"sources.list": {
		description:
			"Discover current capture sources. IDs can change between sessions.",
		schema: z
			.object({
				kind: z.enum(SOURCE_KINDS).default("windows"),
			})
			.strict(),
		readOnly: true,
	},
	"channels.list": {
		description: "List channels, their inputs and listener counts.",
		schema: empty,
		readOnly: true,
	},
	"channels.create": {
		description:
			"Create a named channel. Reuse the same ID and name to retry safely.",
		schema: z.object({ id, name }).strict(),
		readOnly: false,
	},
	"channels.rename": {
		description: "Rename one channel without changing its inputs.",
		schema: z.object({ id, name }).strict(),
		readOnly: false,
	},
	"channels.remove": {
		description:
			"Remove one channel and stop captures no longer used elsewhere.",
		schema: z.object({ id }).strict(),
		readOnly: false,
	},
	"capture.start": {
		description:
			"Attach and start a capture in a channel. Select exactly one source, microphone or device. OS permission may be required. Success means the request was accepted, not audible playback.",
		schema: z
			.object({
				channel: id,
				source: id.optional(),
				microphone: id.optional(),
				device: id.optional(),
				input: z.string().regex(/^\d+$/).default("1"),
			})
			.strict(),
		readOnly: false,
	},
	"capture.stop": {
		description:
			"Detach a stream, or all streams, from a channel. Other channels keep shared captures.",
		schema: z.object({ channel: id, stream: id.optional() }).strict(),
		readOnly: false,
	},
	share: {
		description:
			"Read current listener links and pairing information. Does not enable internet sharing.",
		schema: empty,
		readOnly: true,
	},
} as const;
export type CommandName = keyof typeof commands;
export type CommandRequest = {
	command: CommandName;
	args: Record<string, string>;
};
export type CommandResult =
	| { schemaVersion: 1; ok: true; data: unknown }
	| { schemaVersion: 1; ok: false; error: { code: string; message: string } };
export class CommandError extends Error {
	constructor(
		public code: string,
		message: string,
	) {
		super(message);
	}
}
export function failure(error: unknown): CommandResult {
	if (error instanceof z.ZodError)
		return {
			schemaVersion: 1,
			ok: false,
			error: {
				code: "INVALID_ARGUMENTS",
				message: error.issues
					.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
					.join("; "),
			},
		};
	return {
		schemaVersion: 1,
		ok: false,
		error: {
			code: error instanceof CommandError ? error.code : "COMMAND_FAILED",
			message: error instanceof Error ? error.message : "Command failed",
		},
	};
}
export function parseCommand(input: unknown): CommandRequest {
	const envelope = z
		.object({
			command: z.string(),
			args: z.record(z.string(), z.string()).default({}),
		})
		.strict()
		.parse(input);
	if (!Object.hasOwn(commands, envelope.command))
		throw new CommandError(
			"UNKNOWN_COMMAND",
			"Unknown command. Run discofish --help.",
		);
	const command = envelope.command as CommandName;
	const args = commands[command].schema.parse(envelope.args);
	if (
		command === "capture.start" &&
		["source", "microphone", "device"].filter((key) => envelope.args[key])
			.length !== 1
	)
		throw new CommandError(
			"INVALID_ARGUMENTS",
			"Select exactly one of --source, --microphone or --device.",
		);
	return { command, args };
}

type Channel = {
	id: string;
	streamIds: string[];
	inputDetails?: Array<Record<string, unknown>>;
};
type ChannelSnapshot = { channels: Channel[]; listenerCount?: number };
function compactChannels(snapshot: ChannelSnapshot) {
	return {
		...snapshot,
		channels: snapshot.channels.map((channel) => ({
			...channel,
			inputDetails: channel.inputDetails?.map((input) => {
				const details = { ...input };
				delete details.icon;
				return details;
			}),
		})),
	};
}

type Commands = typeof commands;
type CommandArgs<Name extends CommandName> = z.infer<Commands[Name]["schema"]>;
type CommandHandlers = {
	[Name in CommandName]: (args: CommandArgs<Name>) => Promise<unknown>;
};
type CaptureTarget = { endpoint: string; body: Record<string, unknown> };

function runCommand<Name extends CommandName>(
	handlers: CommandHandlers,
	command: Name,
	args: Record<string, string>,
): Promise<unknown> {
	const typedArgs = commands[command].schema.parse(args) as CommandArgs<Name>;
	return handlers[command](typedArgs);
}

export function createCommandService({
	port,
	controlToken,
	sourceKinds,
}: {
	port: number;
	controlToken: string;
	sourceKinds: readonly SourceKind[];
}) {
	const request = createHostApiClient({ port, controlToken });
	async function host<T = Record<string, unknown>>(
		endpoint: string,
		body?: unknown,
	): Promise<T> {
		try {
			return await request<T>(endpoint, body);
		} catch (error) {
			if (!(error instanceof HostApiError)) throw error;
			throw new CommandError(
				error.code ?? "HOST_REQUEST_FAILED",
				error.message,
			);
		}
	}
	async function requireChannel(id: string) {
		const { channels } = await host<{ channels: Channel[] }>("channels");
		const channel = channels.find((channel) => channel.id === id);
		if (!channel)
			throw new CommandError(
				"CHANNEL_UNAVAILABLE",
				"Channel no longer exists. List channels again.",
			);
		return channel;
	}
	async function findWindow(sourceId: string) {
		const { windows } = await host<{ windows: WindowInfo[] }>("windows");
		const window = windows.find(
			(window) => `window_${window.windowID}` === sourceId,
		);
		if (!window)
			throw new CommandError(
				"SOURCE_UNAVAILABLE",
				"Source is unavailable. List sources again.",
			);
		return window;
	}
	async function resolveCaptureTarget(
		args: CommandArgs<"capture.start">,
	): Promise<CaptureTarget> {
		if (args.source) {
			const window = await findWindow(args.source);
			return {
				endpoint: "start-window",
				body: {
					windowID: window.windowID,
					windowTitle: window.title,
					ownerPID: window.ownerPID,
					ownerAppName: window.ownerAppName,
				},
			};
		}
		if (args.microphone) {
			return {
				endpoint: "start-microphone",
				body: { deviceUID: args.microphone, channel: Number(args.input) },
			};
		}
		return {
			endpoint: "start-device",
			body: { deviceUID: args.device, firstChannel: Number(args.input) },
		};
	}
	async function listSources({ kind }: CommandArgs<"sources.list">) {
		if (!sourceKinds.includes(kind))
			throw new CommandError(
				"UNSUPPORTED",
				"Microphone and device selection are available on macOS.",
			);
		if (kind !== "windows")
			return host(kind === "devices" ? "audio-devices" : kind);
		const result = await host<{
			windows?: WindowInfo[];
			helperConnected?: boolean;
		}>("windows");
		return {
			helperConnected: result.helperConnected,
			sources: (result.windows ?? []).map((window) => ({
				id: `window_${window.windowID}`,
				name: `${window.ownerAppName} - ${window.title}`,
			})),
		};
	}

	const handlers: CommandHandlers = {
		capabilities: async () => ({
			platform: process.platform,
			requiresRunningApp: true,
			sourceKinds,
			commands: Object.keys(commands),
		}),
		status: async () => {
			const [channels, streams, levels] = await Promise.all([
				host<ChannelSnapshot>("channels"),
				host("streams"),
				host("audio-levels"),
			]);
			return {
				...compactChannels(channels),
				...streams,
				channelLevels: levels.channelLevels,
				streamLevels: levels.streamLevels,
			};
		},
		"sources.list": listSources,
		"channels.list": async () =>
			compactChannels(await host<ChannelSnapshot>("channels")),
		"channels.create": (args) =>
			host("channel-command", { action: "create", ...args }),
		"channels.rename": (args) =>
			host("channel-command", { action: "update", ...args }),
		"channels.remove": (args) =>
			host("channel-command", { action: "remove", ...args }),
		"capture.start": async (args) => {
			await requireChannel(args.channel);
			const { endpoint, body } = await resolveCaptureTarget(args);
			const result = await host(endpoint, { channelId: args.channel, ...body });
			return { ...result, state: "requested" };
		},
		"capture.stop": async (args) => {
			const channel = await requireChannel(args.channel);
			const streams = args.stream
				? channel.streamIds.filter((id) => id === args.stream)
				: channel.streamIds;
			for (const streamId of streams)
				await host("stop", { channelId: channel.id, streamId });
			return { stopped: streams };
		},
		share: async () => {
			const [info, p2p, iroh] = await Promise.all([
				host("info"),
				host("p2p"),
				host("iroh"),
			]);
			return {
				localUrl: `http://127.0.0.1:${port}/`,
				lanUrl: `http://${info.ip}:${port}/`,
				p2p,
				iroh,
			};
		},
	};

	return async (input: unknown): Promise<CommandResult> => {
		try {
			const { command, args } = parseCommand(input);
			const data = await runCommand(handlers, command, args);
			return { schemaVersion: 1, ok: true, data };
		} catch (error) {
			return failure(error);
		}
	};
}
