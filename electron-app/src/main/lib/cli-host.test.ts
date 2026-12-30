// @vitest-environment node
import { EventEmitter } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { startCliHost } from "./cli-host";
import { parseCliOptions } from "./cli-options";
import { P2PManager } from "./p2p";
import { createAudioServer } from "./server";

const directories: string[] = [];
beforeEach(() => {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-cli-home-"));
	directories.push(home);
	vi.stubEnv("HOME", home);
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	for (const directory of directories.splice(0))
		fs.rmSync(directory, { recursive: true, force: true });
});

async function availablePort() {
	const server = net.createServer();
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as net.AddressInfo).port;
	await new Promise<void>((resolve) => server.close(() => resolve()));
	return port;
}

function appDirectory() {
	const directory = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-cli-test-"),
	);
	directories.push(directory);
	const renderer = path.join(directory, ".vite/renderer/main_window");
	fs.mkdirSync(renderer, { recursive: true });
	fs.writeFileSync(
		path.join(renderer, "index.html"),
		"<html><body>CLI listener</body></html>",
	);
	return directory;
}

const headless = {
	sourceKinds: ["windows"],
	macosPermissions: true,
	headless: true,
} as const;

function fakeCapture(controls: { start: () => boolean; stop: () => void }) {
	return Object.assign(new EventEmitter(), controls, {
		capabilities: headless,
		isRunning: false,
		prepareDesktopSession: () => {},
	});
}

class ProtocolHelper extends EventEmitter {
	readonly capabilities = headless;
	readonly isRunning = false;
	readonly prepareDesktopSession = () => {};
	private socket: WebSocket | undefined;
	readonly commands: Array<Record<string, unknown>> = [];
	readonly stop = vi.fn(() => this.socket?.terminate());
	constructor(
		private connection: { serverPort: number; controlToken: string },
		private disconnectOnList = false,
	) {
		super();
	}
	start() {
		if (this.socket) return true;
		this.socket = new WebSocket(
			`ws://127.0.0.1:${this.connection.serverPort}/api/audio-input?token=${this.connection.controlToken}`,
		);
		this.socket.on("error", (error) => this.emit("error", error.message));
		this.socket.on("message", (data) => {
			const message = JSON.parse(data.toString());
			this.commands.push(message);
			if (message.type === "list_windows") {
				if (this.disconnectOnList) {
					this.disconnect();
					return;
				}
				this.socket?.send(
					JSON.stringify({
						type: "windows_list",
						requestId: message.requestId,
						windows: [
							{
								windowID: 123,
								title: "Test audio",
								ownerPID: 10,
								ownerAppName: "Fixture",
							},
						],
					}),
				);
			}
			if (message.type === "start_window_capture") {
				this.socket?.send(
					JSON.stringify({
						type: "register_stream",
						streamId: "window_123",
						appName: "Fixture",
						appPid: 10,
					}),
				);
				if (message.requestId)
					this.socket?.send(
						JSON.stringify({ requestId: message.requestId, ok: true }),
					);
			}
		});
		return true;
	}
	disconnect() {
		this.socket?.terminate();
	}
}

describe("terminal host runtime", () => {
	it("reports helper disconnection and releases the host instead of silently losing capture", async () => {
		const port = await availablePort();
		let helper!: ProtocolHelper;
		const onError = vi.fn();
		const session = await startCliHost(
			parseCliOptions(["--source", "123", "--port", String(port)]),
			{
				appDirectory: appDirectory(),
				onError,
				createCapture: (connection) => {
					helper = new ProtocolHelper(connection);
					return helper;
				},
			},
		);
		try {
			helper.disconnect();
			await vi.waitFor(() => {
				expect(onError).toHaveBeenCalledWith(
					expect.stringContaining("disconnected"),
				);
				expect(helper.stop).toHaveBeenCalledOnce();
			});
			await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
		} finally {
			await session.close();
		}
		expect(onError).toHaveBeenCalledOnce();
	});

	it("fails and cleans up if the helper disconnects while listing inputs", async () => {
		const port = await availablePort();
		let helper!: ProtocolHelper;
		const onError = vi.fn();
		await expect(
			startCliHost(parseCliOptions(["--list-inputs", "--port", String(port)]), {
				appDirectory: appDirectory(),
				onError,
				createCapture: (connection) => {
					helper = new ProtocolHelper(connection, true);
					return helper;
				},
			}),
		).rejects.toThrow("disconnected");
		expect(helper.stop).toHaveBeenCalledOnce();
		await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
	});

	it("enables P2P only when requested and cleans up a failed announcement", async () => {
		const port = await availablePort();
		const enable = vi
			.spyOn(P2PManager.prototype, "enableHost")
			.mockResolvedValue({
				host: { enabled: true, pairingCode: "test-pairing", connectedPeers: 0 },
			});
		const destroy = vi.spyOn(P2PManager.prototype, "destroy");
		const options = parseCliOptions([
			"--source",
			"123",
			"--port",
			String(port),
		]);
		const dependencies = {
			appDirectory: appDirectory(),
			createCapture: (connection: {
				serverPort: number;
				controlToken: string;
			}) => new ProtocolHelper(connection),
		};
		const local = await startCliHost(options, dependencies);
		expect(enable).not.toHaveBeenCalled();
		await local.close();
		const remote = await startCliHost({ ...options, p2p: true }, dependencies);
		expect(remote.pairingCode).toBe("test-pairing");
		await remote.close();
		expect(destroy).toHaveBeenCalledOnce();
		enable.mockRejectedValueOnce(new Error("Announcement failed"));
		await expect(
			startCliHost({ ...options, p2p: true }, dependencies),
		).rejects.toThrow("Announcement failed");
		expect(destroy).toHaveBeenCalledTimes(2);
		await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
	});
	it("serves the listener, selects a source, retains host protection and closes live listeners", async () => {
		const port = await availablePort();
		let helper!: ProtocolHelper;
		const onError = vi.fn();
		const options = parseCliOptions([
			"--source",
			"123",
			"--name",
			"Dance floor",
			"--port",
			String(port),
		]);
		const session = await startCliHost(options, {
			appDirectory: appDirectory(),
			onError,
			createCapture: (connection) => {
				helper = new ProtocolHelper(connection);
				return helper;
			},
		});
		const listener = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
		try {
			await new Promise<void>((resolve) => listener.once("open", resolve));
			expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain(
				"CLI listener",
			);
			expect(
				(await fetch(`http://127.0.0.1:${port}/api/host/channels`)).status,
			).toBe(403);
			expect(session.server.state.channels.get("cli")).toMatchObject({
				name: "Dance floor",
				streamIds: ["window_123"],
			});
			await vi.waitFor(() =>
				expect(
					helper.commands.some(
						(message) =>
							message.type === "start_window_capture" &&
							message.windowID === 123,
					),
				).toBe(true),
			);
			expect(session.pairingCode).toBeUndefined();
		} finally {
			await session.close();
		}
		await vi.waitFor(() => expect(listener.readyState).toBe(WebSocket.CLOSED));
		expect(helper.stop).toHaveBeenCalledOnce();
		await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
		await session.close();
		expect(helper.stop).toHaveBeenCalledOnce();
		expect(onError).not.toHaveBeenCalled();
	});

	it("lists sources without starting capture and closes on unavailable source", async () => {
		const port = await availablePort();
		const directory = appDirectory();
		const helpers: ProtocolHelper[] = [];
		const dependencies = {
			appDirectory: directory,
			createCapture: (connection: {
				serverPort: number;
				controlToken: string;
			}) => {
				const helper = new ProtocolHelper(connection);
				helpers.push(helper);
				return helper;
			},
		};
		const listing = await startCliHost(
			parseCliOptions(["--list-inputs", "--port", String(port)]),
			dependencies,
		);
		expect(listing.inputs[0].windowID).toBe(123);
		expect(
			helpers[0].commands.some(
				(message) => message.type === "start_window_capture",
			),
		).toBe(false);
		await listing.close();
		await expect(
			startCliHost(
				parseCliOptions(["--source", "456", "--port", String(port)]),
				dependencies,
			),
		).rejects.toThrow("unavailable");
		expect(helpers[1].stop).toHaveBeenCalledOnce();
		await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
	});

	it("fails occupied-port startup before starting capture", async () => {
		const port = await availablePort();
		const existing = createAudioServer({ port, controlToken: "existing" });
		await existing.ready;
		const start = vi.fn(() => true);
		const stop = vi.fn();
		const helper = fakeCapture({ start, stop });
		try {
			await expect(
				startCliHost(
					parseCliOptions(["--list-inputs", "--port", String(port)]),
					{ appDirectory: appDirectory(), createCapture: () => helper },
				),
			).rejects.toMatchObject({ code: "EADDRINUSE" });
			expect(start).not.toHaveBeenCalled();
			expect(stop).toHaveBeenCalledOnce();
		} finally {
			await existing.close();
		}
	});

	it("stops capture at once when aborted during a slow network enable", async () => {
		const port = await availablePort();
		vi.spyOn(P2PManager.prototype, "enableHost").mockReturnValue(
			new Promise(() => undefined),
		);
		const controller = new AbortController();
		let helper: ProtocolHelper | undefined;
		const hosting = startCliHost(
			parseCliOptions(["--source", "123", "--port", String(port), "--p2p"]),
			{
				appDirectory: appDirectory(),
				signal: controller.signal,
				createCapture: (connection) => {
					helper = new ProtocolHelper(connection);
					return helper;
				},
			},
		);
		await vi.waitFor(
			() =>
				expect(helper?.commands.map((command) => command.type)).toContain(
					"start_window_capture",
				),
			{ timeout: 5000 },
		);
		await vi.waitFor(() =>
			expect(P2PManager.prototype.enableHost).toHaveBeenCalled(),
		);

		controller.abort();
		await new Promise((resolve) => setTimeout(resolve, 50));

		expect(helper?.stop).toHaveBeenCalled();
		void hosting.catch(() => undefined);
	});

	it("closes resources if helper startup fails or startup is aborted", async () => {
		const port = await availablePort();
		const helper = fakeCapture({
			start: vi.fn(() => false),
			stop: vi.fn(),
		});
		const options = parseCliOptions(["--list-inputs", "--port", String(port)]);
		const dependencies = {
			appDirectory: appDirectory(),
			createCapture: () => helper,
		};
		await expect(startCliHost(options, dependencies)).rejects.toThrow(
			"capture helper",
		);
		expect(helper.stop).toHaveBeenCalledOnce();
		const controller = new AbortController();
		controller.abort();
		await expect(
			startCliHost(options, { ...dependencies, signal: controller.signal }),
		).rejects.toThrow();
		expect(helper.stop).toHaveBeenCalledTimes(2);
		await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
	});
});
