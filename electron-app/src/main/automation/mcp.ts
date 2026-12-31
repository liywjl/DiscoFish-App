import fs from "node:fs";
import net from "node:net";
import type { Readable } from "node:stream";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolveAppVersion } from "../../server/monitoring/app-version";
import {
	type CommandName,
	type CommandRequest,
	type CommandResult,
	commands,
	failure,
} from "./commands";

export function createMcpServer(
	call: (request: CommandRequest) => Promise<CommandResult>,
) {
	const server = new McpServer({
		name: "discofish",
		version: resolveAppVersion(),
	});
	for (const [name, command] of Object.entries(commands)) {
		server.registerTool(
			name.replaceAll(".", "_"),
			{
				description: command.description,
				inputSchema: command.schema,
				annotations: {
					readOnlyHint: command.readOnly,
					destructiveHint:
						name === "channels.remove" || name === "capture.stop",
					idempotentHint: name !== "capture.start",
					openWorldHint: false,
				},
			},
			async (args: Record<string, unknown>) => {
				let result: CommandResult;
				try {
					result = await call({
						command: name as CommandName,
						args: args as Record<string, string>,
					});
				} catch (error) {
					result = failure(error);
				}
				return {
					content: [{ type: "text" as const, text: JSON.stringify(result) }],
					structuredContent: result,
					isError: !result.ok,
				};
			},
		);
	}
	return server;
}
// Electron's own code replaces process.stdin on Windows with a stream that is
// always at end of input, so requests have to be read from the descriptor itself.
export function openMcpInput(
	platform: NodeJS.Platform = process.platform,
	openSocket: (options: net.SocketConstructorOpts) => Readable = (options) =>
		new net.Socket(options),
	openFile: () => Readable = () =>
		fs.createReadStream("", { fd: 0, autoClose: false }),
): Readable {
	if (platform !== "win32") return process.stdin;
	try {
		return openSocket({ fd: 0, readable: true, writable: false });
	} catch {}
	try {
		return openFile();
	} catch {
		return process.stdin;
	}
}

export async function serveMcp(
	call: (request: CommandRequest) => Promise<CommandResult>,
	{
		input = openMcpInput(),
		onInputEnd,
	}: { input?: Readable; onInputEnd?: () => void } = {},
) {
	const server = createMcpServer(call);
	// Before connecting, because a client can close straight away.
	if (onInputEnd) input.once("end", onInputEnd);
	await server.connect(new StdioServerTransport(input, process.stdout));
	return server;
}
