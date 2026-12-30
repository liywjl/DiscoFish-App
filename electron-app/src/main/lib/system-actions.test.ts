// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handle: vi.fn(),
	openExternal: vi.fn(),
	relaunch: vi.fn(),
	quit: vi.fn(),
	checkForUpdates: vi.fn(),
	openUpdateDownload: vi.fn(),
}));
vi.mock("./update-check", () => ({
	checkForUpdates: mocks.checkForUpdates,
	openUpdateDownload: mocks.openUpdateDownload,
}));
vi.mock("electron", () => ({
	ipcMain: { handle: mocks.handle },
	shell: { openExternal: mocks.openExternal },
	app: { isPackaged: true, relaunch: mocks.relaunch, quit: mocks.quit },
}));

import { createHostIpc } from "./host-ipc";
import { registerSystemActions } from "./system-actions";

const HOST_ORIGIN = "http://127.0.0.1:3456";
const hostIpc = () =>
	createHostIpc({ hostId: () => 42, hostOrigin: HOST_ORIGIN });

beforeEach(() => vi.clearAllMocks());
describe("system action boundary", () => {
	it.each([
		"check-updates",
		"download-update",
	])("restricts %s to the host", async (action) => {
		registerSystemActions(hostIpc());
		const handler = mocks.handle.mock.calls[0][1];
		const frame = { origin: HOST_ORIGIN };
		await expect(
			handler(
				{ sender: { id: 7, mainFrame: frame }, senderFrame: frame },
				action,
			),
		).rejects.toThrow("host window");
		await expect(
			handler(
				{ sender: { id: 42, mainFrame: frame }, senderFrame: {} },
				action,
			),
		).rejects.toThrow("host window");
		expect(mocks.checkForUpdates).not.toHaveBeenCalled();
		expect(mocks.openUpdateDownload).not.toHaveBeenCalled();
		await handler(
			{ sender: { id: 42, mainFrame: frame }, senderFrame: frame },
			action,
		);
		const expected =
			action === "check-updates"
				? mocks.checkForUpdates
				: mocks.openUpdateDownload;
		expect(expected).toHaveBeenCalledOnce();
	});
	it("rejects other windows and subframes before invoking any action", async () => {
		registerSystemActions(hostIpc());
		const handler = mocks.handle.mock.calls[0][1];
		const frame = { origin: HOST_ORIGIN };
		await expect(
			handler(
				{ sender: { id: 7, mainFrame: frame }, senderFrame: frame },
				"restart",
			),
		).rejects.toThrow("host window");
		await expect(
			handler(
				{ sender: { id: 42, mainFrame: frame }, senderFrame: {} },
				"restart",
			),
		).rejects.toThrow("host window");
		expect(mocks.relaunch).not.toHaveBeenCalled();
		expect(mocks.openExternal).not.toHaveBeenCalled();
	});

	it("accepts a host restart but rejects arbitrary URLs", async () => {
		registerSystemActions(hostIpc());
		const handler = mocks.handle.mock.calls[0][1];
		const frame = { origin: HOST_ORIGIN };
		const event = { sender: { id: 42, mainFrame: frame }, senderFrame: frame };
		await expect(handler(event, "file:///private/data")).rejects.toThrow(
			"Unknown",
		);
		await handler(event, "restart");
		expect(mocks.relaunch).toHaveBeenCalledOnce();
		expect(mocks.quit).toHaveBeenCalledOnce();
	});
});
