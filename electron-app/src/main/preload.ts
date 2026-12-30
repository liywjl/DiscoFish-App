import { contextBridge, ipcRenderer } from "electron";
import type { AutomationAction } from "../shared/automation";
import {
	AUTOMATION_CHANNEL,
	CONTROL_TOKEN_CHANNEL,
	SUPPORT_SAVE_CHANNEL,
	SYSTEM_ACTION_CHANNEL,
} from "../shared/ipc-channels";
import type { SettingsDestination } from "../shared/permissions";

// We primarily use HTTP(/api) + WS from the renderer.
// This bridge is kept minimal for security.

// The per-launch control token authenticates the renderer's calls to the
// host-only /api/host API. It is fetched over IPC rather than passed on the
// command line: process arguments are visible to every other process running as
// this user (`ps`), and the token is full host control — app/window
// enumeration, capture start/stop, P2P toggles. IPC keeps it inside the
// process boundary. The main process answers only the genuine host window.
function readControlToken(): string {
	try {
		const token: unknown = ipcRenderer.sendSync(CONTROL_TOKEN_CHANNEL);
		return typeof token === "string" ? token : "";
	} catch {
		return "";
	}
}

contextBridge.exposeInMainWorld("audioStreamer", {
	version: 1,
	automation: (action: AutomationAction) =>
		ipcRenderer.invoke(AUTOMATION_CHANNEL, action),
	saveSupportReport: (text: string) =>
		ipcRenderer.invoke(SUPPORT_SAVE_CHANNEL, text),
	controlToken: readControlToken(),
	systemInfo: () => ipcRenderer.invoke(SYSTEM_ACTION_CHANNEL, "info"),
	openSettings: (destination: SettingsDestination) =>
		ipcRenderer.invoke(SYSTEM_ACTION_CHANNEL, destination),
	restart: () => ipcRenderer.invoke(SYSTEM_ACTION_CHANNEL, "restart"),
	checkForUpdates: () =>
		ipcRenderer.invoke(SYSTEM_ACTION_CHANNEL, "check-updates"),
	openUpdateDownload: () =>
		ipcRenderer.invoke(SYSTEM_ACTION_CHANNEL, "download-update"),
});
