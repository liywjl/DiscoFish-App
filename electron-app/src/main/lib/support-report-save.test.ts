// @vitest-environment node

import {
	createSupportReport,
	serializeSupportReport,
} from "@discofish/protocol";
import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handle: vi.fn(),
	showSaveDialog: vi.fn(),
	writeFile: vi.fn(),
}));
vi.mock("electron", () => ({
	ipcMain: { handle: mocks.handle },
	dialog: { showSaveDialog: mocks.showSaveDialog },
}));
vi.mock("node:fs/promises", () => ({ writeFile: mocks.writeFile }));

import { createHostIpc } from "./host-ipc";
import { registerSupportReportSave } from "./support-report-save";

const HOST_ORIGIN = "http://127.0.0.1:3456";

it("authorizes the host main frame, validates reports, and writes only a user-selected path", async () => {
	registerSupportReportSave(
		createHostIpc({ hostId: () => 42, hostOrigin: HOST_ORIGIN }),
	);
	const handler = mocks.handle.mock.calls[0][1];
	const frame = { origin: HOST_ORIGIN };
	const event = { sender: { id: 42, mainFrame: frame }, senderFrame: frame };
	const text = serializeSupportReport(
		createSupportReport([{ role: "listener", availability: "unavailable" }]),
	);
	await expect(handler({ ...event, senderFrame: {} }, text)).rejects.toThrow(
		"host window",
	);
	await expect(handler({ ...event, sender: { id: 7 } }, text)).rejects.toThrow(
		"host window",
	);
	await expect(handler(event, "not JSON")).rejects.toThrow();
	expect(mocks.showSaveDialog).not.toHaveBeenCalled();
	mocks.showSaveDialog.mockResolvedValueOnce({ canceled: true });
	expect(await handler(event, text)).toBe("cancelled");
	expect(mocks.writeFile).not.toHaveBeenCalled();
	mocks.showSaveDialog.mockResolvedValueOnce({
		canceled: false,
		filePath: "/chosen/report.json",
	});
	expect(await handler(event, text)).toBe("saved");
	expect(mocks.writeFile).toHaveBeenCalledWith("/chosen/report.json", text, {
		mode: 0o600,
	});
});
