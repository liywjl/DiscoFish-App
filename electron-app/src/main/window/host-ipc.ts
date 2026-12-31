import { type IpcMainEvent, type IpcMainInvokeEvent, ipcMain } from "electron";

type HostIpcEvent = Pick<
	IpcMainEvent | IpcMainInvokeEvent,
	"sender" | "senderFrame"
>;

export type HostIpc = {
	isHostPage(event: HostIpcEvent): boolean;
	handle(channel: string, handler: (input: unknown) => unknown): void;
};

export function createHostIpc({
	hostId,
	hostOrigin,
}: {
	hostId: () => number | null;
	hostOrigin: string;
}): HostIpc {
	function isHostPage({ sender, senderFrame }: HostIpcEvent): boolean {
		const isHostMainFrame =
			sender.id === hostId() &&
			senderFrame !== null &&
			senderFrame === sender.mainFrame;
		return isHostMainFrame && senderFrame.origin === hostOrigin;
	}

	return {
		isHostPage,
		handle(channel, handler) {
			ipcMain.handle(channel, async (event, input: unknown) => {
				if (!isHostPage(event)) {
					throw new Error("This is only available in the host window.");
				}
				return handler(input);
			});
		},
	};
}
