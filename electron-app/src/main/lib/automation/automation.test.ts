// @vitest-environment node
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it } from "vitest";
import { createAudioServer } from "../server";
import { resolveAppVersion } from "../server/app-version";
import { runAutomationCli } from "./cli";
import { createCommandService, parseCommand } from "./commands";
import { callAutomation } from "./connection";
import { createLauncher, launcherContents } from "./install";
import { createMcpServer } from "./mcp";
import { startAutomationServer } from "./server";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
	for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
	const directory = await fs.mkdtemp(
		path.join(os.tmpdir(), "discofish-automation-"),
	);
	cleanup.push(() => fs.rm(directory, { recursive: true, force: true }));
	const reservation = net.createServer();
	await new Promise<void>((resolve) =>
		reservation.listen(0, "127.0.0.1", resolve),
	);
	const port = (reservation.address() as net.AddressInfo).port;
	await new Promise<void>((resolve) => reservation.close(() => resolve()));
	const host = createAudioServer({
		port,
		controlToken: "host-only-token",
		listenHost: "127.0.0.1",
	});
	await host.ready;
	cleanup.push(() => host.close());
	const execute = createCommandService({
		port,
		controlToken: "host-only-token",
		sourceKinds: ["windows"],
	});
	const connection = path.join(directory, "private", "connection.json");
	const server = await startAutomationServer(execute, connection);
	cleanup.push(() => server.close());
	return { host, execute, connection, server, directory, port };
}
it("shares channel state across CLI and host edits, validates commands, and preserves unrelated channels", async () => {
	const { connection, port } = await fixture();
	let output = "";
	const code = await runAutomationCli(
		[
			"channels",
			"create",
			"--id",
			"dance",
			"--name",
			"Dance floor",
			"--json",
			"--connection",
			connection,
		],
		(text) => {
			output += text;
		},
	);
	expect(code).toBe(0);
	expect(JSON.parse(output)).toMatchObject({ schemaVersion: 1, ok: true });
	await callAutomation(
		{ command: "channels.create", args: { id: "chill", name: "Chill" } },
		connection,
	);
	const response = await fetch(
		`http://127.0.0.1:${port}/api/host/channel-command`,
		{
			method: "POST",
			headers: {
				"x-control-token": "host-only-token",
				"content-type": "application/json",
			},
			body: JSON.stringify({
				action: "update",
				id: "dance",
				name: "Renamed in UI",
			}),
		},
	);
	expect(response.ok).toBe(true);
	const result = await callAutomation(
		{ command: "channels.list", args: {} },
		connection,
	);
	expect(result).toMatchObject({
		ok: true,
		data: {
			channels: [
				expect.objectContaining({ id: "dance", name: "Renamed in UI" }),
				expect.objectContaining({ id: "chill" }),
			],
		},
	});
	expect(
		await callAutomation(
			{ command: "channels.create", args: { id: "chill", name: "Chill" } },
			connection,
		),
	).toMatchObject({ ok: true });
	expect(
		await callAutomation(
			{ command: "channels.create", args: { id: "chill", name: "Conflict" } },
			connection,
		),
	).toMatchObject({ ok: false });
	output = "";
	expect(
		await runAutomationCli(
			["channels", "create", "--id", "oops", "--json"],
			(text) => {
				output += text;
			},
		),
	).toBe(1);
	expect(JSON.parse(output).error.code).toBe("INVALID_ARGUMENTS");
	expect(() =>
		parseCommand({
			command: "capture.start",
			args: { channel: "dance", source: "window_1", microphone: "mic" },
		}),
	).toThrow("exactly one");
});
it("ignores output closed by whatever was reading it", async () => {
	await runAutomationCli(["--version"], () => undefined);
	const closed = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });

	expect(() => process.stdout.emit("error", closed)).not.toThrow();
	expect(() => process.stderr.emit("error", closed)).not.toThrow();
});

it("protects local access from listeners and browser Origins and revokes credentials", async () => {
	const { connection, server } = await fixture();
	const discovery = JSON.parse(await fs.readFile(connection, "utf8"));
	const url = `http://127.0.0.1:${discovery.port}/command`;
	expect((await fetch(url, { method: "POST" })).status).toBe(403);
	expect(
		(
			await fetch(url, {
				method: "POST",
				headers: {
					authorization: `Bearer ${discovery.token}`,
					origin: "http://127.0.0.1",
				},
			})
		).status,
	).toBe(403);
	if (process.platform !== "win32")
		expect((await fs.stat(connection)).mode & 0o777).toBe(0o600);
	await server.close();
	cleanup.pop();
	await expect(fs.stat(connection)).rejects.toMatchObject({ code: "ENOENT" });
	await expect(
		callAutomation({ command: "status", args: {} }, connection),
	).rejects.toMatchObject({ code: "APP_UNAVAILABLE" });
});
it("serves MCP tools through the same authenticated connection", async () => {
	const { connection } = await fixture();
	const mcp = createMcpServer((request) => callAutomation(request, connection));
	const client = new Client({ name: "integration-test", version: "1" });
	const [clientTransport, serverTransport] =
		InMemoryTransport.createLinkedPair();
	await mcp.connect(serverTransport);
	await client.connect(clientTransport);
	cleanup.push(() => client.close());
	expect(client.getServerVersion()?.version).toBe(resolveAppVersion());
	const list = await client.listTools();
	expect(
		list.tools.find((tool) => tool.name === "channels_list")?.annotations
			?.readOnlyHint,
	).toBe(true);
	expect(
		await client.callTool({
			name: "channels_create",
			arguments: { id: "mcp", name: "MCP channel" },
		}),
	).toMatchObject({ isError: false });
	expect(
		await callAutomation({ command: "channels.list", args: {} }, connection),
	).toMatchObject({
		data: { channels: [expect.objectContaining({ id: "mcp" })] },
	});
	expect(
		await client.callTool({
			name: "channels_rename",
			arguments: { id: "missing", name: "No" },
		}),
	).toMatchObject({ isError: true });
});
it("installs and removes a quoted launcher without replacing unrelated files", async () => {
	const directory = await fs.mkdtemp(
		path.join(os.tmpdir(), "discofish-launcher-"),
	);
	cleanup.push(() => fs.rm(directory, { recursive: true, force: true }));
	const launcher = createLauncher({
		directory,
		platform: "linux",
		executable: "/Applications/A user's app",
		args: ["--automation-cli", "--connection", "/private/test file"],
	});
	await launcher.install();
	const status = await launcher.status(true);
	expect(status.installed).toBe(true);
	expect(await fs.readFile(status.launcherPath, "utf8")).toContain(
		`user'"'"'s`,
	);
	expect(JSON.parse(status.mcpConfig).mcpServers.discofish.args.at(-1)).toBe(
		"mcp",
	);
	await launcher.uninstall();
	await fs.writeFile(status.launcherPath, "unrelated");
	await expect(launcher.install()).rejects.toThrow("unrelated");
	await expect(launcher.uninstall()).rejects.toThrow("unrelated");
	expect(() => launcherContents("C:\\bad%path", [], "win32")).toThrow(
		"Move DiscoFish",
	);
});

it("discovers sources, starts capture with server metadata and preserves capture shared by another channel", async () => {
	const { host, connection, port } = await fixture();
	const { default: WebSocket } = await import("ws");
	const helper = new WebSocket(
		`ws://127.0.0.1:${port}/api/audio-input?token=host-only-token`,
	);
	const messages: Array<{ type: string; streamId?: string }> = [];
	helper.on("message", (bytes) => {
		const message = JSON.parse(bytes.toString());
		messages.push(message);
		if (message.type === "list_windows")
			helper.send(
				JSON.stringify({
					type: "windows_list",
					windows: [
						{
							windowID: 123,
							title: "Music",
							ownerPID: 9,
							ownerAppName: "Fixture",
						},
					],
				}),
			);
		if (message.type === "start_window_capture")
			helper.send(
				JSON.stringify({
					type: "register_stream",
					streamId: "window_123",
					appName: "Fixture",
					appPid: 9,
				}),
			);
	});
	await new Promise<void>((resolve) => helper.once("open", resolve));
	cleanup.push(async () => {
		helper.terminate();
	});
	host.state.windowsCache = [
		{ windowID: 123, title: "Music", ownerPID: 9, ownerAppName: "Fixture" },
	];
	const call = (command: Parameters<typeof callAutomation>[0]) =>
		callAutomation(command, connection);
	expect(await call({ command: "sources.list", args: {} })).toMatchObject({
		data: { sources: [{ id: "window_123" }] },
	});
	for (const id of ["first", "second"]) {
		await call({ command: "channels.create", args: { id, name: id } });
		expect(
			await call({
				command: "capture.start",
				args: { channel: id, source: "window_123" },
			}),
		).toMatchObject({ ok: true, data: { state: "requested" } });
	}
	expect(host.state.channels.get("first")?.inputDetails).toMatchObject([
		{ name: "Fixture - Music", streamId: "window_123" },
	]);
	await call({ command: "channels.remove", args: { id: "first" } });
	expect(
		messages.filter((message) => message.type === "stop_capture"),
	).toHaveLength(0);
	await call({ command: "capture.stop", args: { channel: "second" } });
	await new Promise((resolve) => setTimeout(resolve, 30));
	expect(messages).toContainEqual({
		type: "stop_capture",
		streamId: "window_123",
	});
	expect(host.state.channels.get("second")?.inputDetails).toEqual([]);
});

describe("a bare discofish launcher", () => {
	it("still prints the version", async () => {
		let written = "";
		await runAutomationCli(["--version"], (text) => {
			written += text;
		});

		expect(written).toContain("(automation protocol 1)");
	});

	it("shows help, since the launcher always passes its connection path", async () => {
		let written = "";
		const code = await runAutomationCli(
			["--connection", "/tmp/discofish/connection.json"],
			(text) => {
				written += text;
			},
		);

		expect(code).toBe(0);
		expect(written).toContain("discofish");
	});
});
