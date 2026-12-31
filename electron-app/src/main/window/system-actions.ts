import { app, shell } from "electron";
import { SYSTEM_ACTION_CHANNEL } from "../../shared/ipc-channels";
import type { HostIpc } from "./host-ipc";
import { checkForUpdates, openUpdateDownload } from "./update-check";

const settingsUrls = {
	microphone:
		"x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
	recording:
		"x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
	network:
		"x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork",
	firewall:
		"x-apple.systempreferences:com.apple.Network-Settings.extension?Firewall",
};

type SettingsPane = keyof typeof settingsUrls;

const actions: Record<string, () => unknown> = {
	"check-updates": checkForUpdates,
	"download-update": openUpdateDownload,
	info: () => ({
		platform: process.platform,
		packaged: app.isPackaged,
		macOSVersion:
			process.platform === "darwin" ? process.getSystemVersion() : "",
	}),
	restart: () => {
		app.relaunch();
		app.quit();
	},
};

function isSystemAction(action: unknown): action is string {
	return typeof action === "string" && Object.hasOwn(actions, action);
}

function isMacSettingsPane(action: unknown): action is SettingsPane {
	return (
		process.platform === "darwin" &&
		typeof action === "string" &&
		Object.hasOwn(settingsUrls, action)
	);
}

export function registerSystemActions(hostIpc: HostIpc) {
	hostIpc.handle(SYSTEM_ACTION_CHANNEL, async (action) => {
		if (isSystemAction(action)) return actions[action]();
		if (!isMacSettingsPane(action)) throw new Error("Unknown system action.");
		await shell.openExternal(settingsUrls[action]);
	});
}
