import fs from "node:fs/promises";
import path from "node:path";
import { app } from "electron";
import type { AutomationAction } from "../../shared/automation";
import { AUTOMATION_CHANNEL } from "../../shared/ipc-channels";
import type { SourceKind } from "../recorders/backend";
import { createSerialQueue } from "../remote-access/serial-queue";
import type { HostIpc } from "../window/host-ipc";
import { createCommandService } from "./commands";
import { createLauncher } from "./install";
import { startAutomationServer } from "./server";

export function registerAutomation({
	hostIpc,
	port,
	controlToken,
	sourceKinds,
}: {
	hostIpc: HostIpc;
	port: number;
	controlToken: string;
	sourceKinds: readonly SourceKind[];
}) {
	const directory = path.join(app.getPath("userData"), "automation");
	const connectionPath = path.join(directory, "connection.json");
	const preferencePath = path.join(directory, "enabled.json");
	const args = app.isPackaged ? [] : [app.getAppPath()];
	const launcher = createLauncher({
		executable: process.execPath,
		args: [...args, "--automation-cli", "--connection", connectionPath],
	});
	const enqueue = createSerialQueue();
	let server: Awaited<ReturnType<typeof startAutomationServer>> | undefined;

	async function enable() {
		server ??= await startAutomationServer(
			createCommandService({ port, controlToken, sourceKinds }),
			connectionPath,
		);
	}
	async function disable() {
		const current = server;
		server = undefined;
		await current?.close();
	}
	async function persistPreference(enabled: boolean) {
		await fs.mkdir(directory, { recursive: true, mode: 0o700 });
		const temporary = `${preferencePath}.tmp`;
		await fs.writeFile(temporary, JSON.stringify(enabled), { mode: 0o600 });
		await fs.rename(temporary, preferencePath);
	}
	async function setEnabled(enabled: boolean) {
		await persistPreference(enabled);
		if (!enabled) return disable();
		try {
			await enable();
		} catch (error) {
			await persistPreference(false);
			throw error;
		}
	}
	async function restorePreference() {
		try {
			if (JSON.parse(await fs.readFile(preferencePath, "utf8")) === true)
				await enable();
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT")
				console.error("[automation] Could not restore local access:", error);
		}
	}

	const actions: Record<AutomationAction, () => Promise<unknown>> = {
		status: async () => {},
		enable: () => setEnabled(true),
		disable: () => setEnabled(false),
		install: () => launcher.install(),
		uninstall: () => launcher.uninstall(),
	};
	function isAutomationAction(action: unknown): action is AutomationAction {
		return typeof action === "string" && Object.hasOwn(actions, action);
	}

	void enqueue(restorePreference);
	hostIpc.handle(AUTOMATION_CHANNEL, (action) =>
		enqueue(async () => {
			if (!isAutomationAction(action))
				throw new Error("Unknown automation action.");
			await actions[action]();
			return launcher.status(Boolean(server));
		}),
	);
	return { close: () => enqueue(disable) };
}
