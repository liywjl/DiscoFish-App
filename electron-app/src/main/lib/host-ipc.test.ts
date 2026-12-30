// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: { handle: mocks.handle } }));

import { createHostIpc } from "./host-ipc";

const HOST_ORIGIN = "http://127.0.0.1:3456";

beforeEach(() => vi.clearAllMocks());

function hostEvent(origin = HOST_ORIGIN) {
	const mainFrame = { origin };
	return { sender: { id: 42, mainFrame }, senderFrame: mainFrame };
}

describe("host IPC", () => {
	it("runs the handler only for the host window's own page", async () => {
		const handler = vi.fn(async (input: unknown) => `handled ${input}`);
		createHostIpc({ hostId: () => 42, hostOrigin: HOST_ORIGIN }).handle(
			"channel",
			handler,
		);
		const listener = mocks.handle.mock.calls[0][1];

		await expect(listener(hostEvent(), "ping")).resolves.toBe("handled ping");
		await expect(
			listener({ ...hostEvent(), senderFrame: { origin: HOST_ORIGIN } }, "x"),
		).rejects.toThrow("host window");
		await expect(
			listener({ ...hostEvent(), sender: { id: 7 } }, "x"),
		).rejects.toThrow("host window");
		expect(handler).toHaveBeenCalledOnce();
	});

	it("refuses the host window once it shows a page from another origin", async () => {
		const handler = vi.fn();
		createHostIpc({ hostId: () => 42, hostOrigin: HOST_ORIGIN }).handle(
			"channel",
			handler,
		);
		const listener = mocks.handle.mock.calls[0][1];

		await expect(
			listener(hostEvent("https://example.com"), "x"),
		).rejects.toThrow("host window");
		expect(handler).not.toHaveBeenCalled();
	});
});
