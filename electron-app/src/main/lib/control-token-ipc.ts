import { ipcMain } from "electron";
import { CONTROL_TOKEN_CHANNEL } from "../../shared/ipc-channels";
import type { HostIpc } from "./host-ipc";

export function registerControlTokenIpc({
	hostIpc,
	token,
}: {
	hostIpc: HostIpc;
	token: string;
}) {
	ipcMain.on(CONTROL_TOKEN_CHANNEL, (event) => {
		event.returnValue = hostIpc.isHostPage(event) ? token : "";
	});
}
