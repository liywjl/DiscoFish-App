// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { AUTOMATION_CHANNEL } from "../../shared/ipc-channels";
import { createHostIpc } from "../window/host-ipc";
import { registerAutomation } from "./setup";

const HOST_ORIGIN = "http://127.0.0.1:3456";
const register = () =>
	registerAutomation({
		hostIpc: createHostIpc({ hostId: () => 42, hostOrigin: HOST_ORIGIN }),
		port: 3456,
		controlToken: "host-token",
		sourceKinds: ["apps"],
	});

const mocks = vi.hoisted(() => ({ getPath: vi.fn(), handle: vi.fn() }));
vi.mock("electron", () => ({
	app: {
		isPackaged: true,
		getPath: mocks.getPath,
		getAppPath: () => "/fixture/app",
	},
	ipcMain: { handle: mocks.handle },
}));
const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
	for (const close of cleanups.splice(0).reverse()) await close();
	vi.clearAllMocks();
});
it("restricts setup to the top-level host frame and restores only explicitly enabled access", async () => {
	const directory = await fs.mkdtemp(
		path.join(os.tmpdir(), "discofish-setup-"),
	);
	cleanups.push(() => fs.rm(directory, { force: true, recursive: true }));
	mocks.getPath.mockReturnValue(directory);
	const setup = register();
	cleanups.push(() => setup.close());
	expect(mocks.handle).toHaveBeenCalledWith(
		AUTOMATION_CHANNEL,
		expect.any(Function),
	);
	const handle = mocks.handle.mock.calls[0][1];
	const mainFrame = { origin: HOST_ORIGIN };
	const event = { sender: { id: 42, mainFrame }, senderFrame: mainFrame };
	await expect(
		handle({ ...event, senderFrame: { origin: HOST_ORIGIN } }, "enable"),
	).rejects.toThrow("host window");
	await expect(
		handle({ ...event, sender: { id: 7, mainFrame } }, "enable"),
	).rejects.toThrow("host window");
	expect(await handle(event, "status")).toMatchObject({ enabled: false });
	expect(await handle(event, "enable")).toMatchObject({ enabled: true });
	const connection = path.join(directory, "automation/connection.json");
	const previous = JSON.parse(await fs.readFile(connection, "utf8"));
	await setup.close();
	const restored = register();
	cleanups.push(() => restored.close());
	const next = mocks.handle.mock.calls[1][1];
	expect(await next(event, "status")).toMatchObject({ enabled: true });
	expect(JSON.parse(await fs.readFile(connection, "utf8")).token).not.toBe(
		previous.token,
	);
	expect(await next(event, "disable")).toMatchObject({ enabled: false });
	await expect(fs.stat(connection)).rejects.toMatchObject({ code: "ENOENT" });
	expect(
		JSON.parse(
			await fs.readFile(
				path.join(directory, "automation/enabled.json"),
				"utf8",
			),
		),
	).toBe(false);
});

it("handles settings requests before local access has been restored", async () => {
	const directory = await fs.mkdtemp(
		path.join(os.tmpdir(), "discofish-setup-"),
	);
	cleanups.push(() => fs.rm(directory, { force: true, recursive: true }));
	mocks.getPath.mockReturnValue(directory);
	const setup = register();
	expect(mocks.handle).toHaveBeenCalledWith(
		AUTOMATION_CHANNEL,
		expect.any(Function),
	);
	cleanups.push(() => setup.close());
	const handle = mocks.handle.mock.calls[0][1];
	const mainFrame = { origin: HOST_ORIGIN };
	const event = { sender: { id: 42, mainFrame }, senderFrame: mainFrame };
	expect(await handle(event, "status")).toMatchObject({ enabled: false });
});

it.skipIf(process.platform === "win32")(
	"switches the preference back off when local access cannot start",
	async () => {
		const directory = await fs.mkdtemp(
			path.join(os.tmpdir(), "discofish-setup-"),
		);
		cleanups.push(() => fs.rm(directory, { force: true, recursive: true }));
		mocks.getPath.mockReturnValue(directory);
		const automationDirectory = path.join(directory, "automation");
		await fs.mkdir(automationDirectory);
		await fs.chmod(automationDirectory, 0o755);
		const setup = register();
		cleanups.push(() => setup.close());
		const handle = mocks.handle.mock.calls[0][1];
		const mainFrame = { origin: HOST_ORIGIN };
		const event = { sender: { id: 42, mainFrame }, senderFrame: mainFrame };

		await expect(handle(event, "enable")).rejects.toThrow("private");

		const preference = path.join(automationDirectory, "enabled.json");
		expect(JSON.parse(await fs.readFile(preference, "utf8"))).toBe(false);
		expect(await fs.readdir(automationDirectory)).toEqual(["enabled.json"]);
	},
);
