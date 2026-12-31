// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONTROL_TOKEN_CHANNEL } from "../../shared/ipc-channels";

const mocks = vi.hoisted(() => ({ on: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: { on: mocks.on } }));

import { registerControlTokenIpc } from "./control-token-ipc";
import { createHostIpc } from "./host-ipc";

beforeEach(() => vi.clearAllMocks());

const HOST_ORIGIN = "http://127.0.0.1:3456";

describe("control token IPC", () => {
	it("only gives the secret to the current host's main frame", () => {
		let hostId: number | null = 42;
		registerControlTokenIpc({
			hostIpc: createHostIpc({ hostId: () => hostId, hostOrigin: HOST_ORIGIN }),
			token: "test-control-token",
		});
		expect(mocks.on).toHaveBeenCalledWith(
			CONTROL_TOKEN_CHANNEL,
			expect.any(Function),
		);
		const handler = mocks.on.mock.calls[0][1];
		const mainFrame = { origin: HOST_ORIGIN };
		const hostEvent = {
			sender: { id: 42, mainFrame },
			senderFrame: mainFrame,
			returnValue: undefined,
		};
		handler(hostEvent);
		expect(hostEvent.returnValue).toBe("test-control-token");

		for (const event of [
			{ ...hostEvent, sender: { id: 7, mainFrame } },
			{ ...hostEvent, senderFrame: { origin: HOST_ORIGIN } },
			{ ...hostEvent, senderFrame: null },
		]) {
			handler(event);
			expect(event.returnValue).toBe("");
		}

		hostId = null;
		handler(hostEvent);
		expect(hostEvent.returnValue).toBe("");
	});

	it("refuses the host window once it shows a page from another origin", () => {
		registerControlTokenIpc({
			hostIpc: createHostIpc({ hostId: () => 42, hostOrigin: HOST_ORIGIN }),
			token: "test-control-token",
		});
		const handler = mocks.on.mock.calls[0][1];
		for (const origin of [
			"http://localhost:3456",
			"http://[::1]:3456",
			"http://127.0.0.1:5173",
			"null",
		]) {
			const mainFrame = { origin };
			const event = {
				sender: { id: 42, mainFrame },
				senderFrame: mainFrame,
				returnValue: undefined,
			};
			handler(event);
			expect(event.returnValue).toBe("");
		}
	});
});
