import { writeFile } from "node:fs/promises";
import {
	parseSupportReport,
	serializeSupportReport,
} from "@discofish/protocol";
import { dialog } from "electron";
import { SUPPORT_SAVE_CHANNEL } from "../../shared/ipc-channels";
import type { HostIpc } from "./host-ipc";

export function registerSupportReportSave(hostIpc: HostIpc) {
	hostIpc.handle(SUPPORT_SAVE_CHANNEL, async (input) => {
		if (typeof input !== "string") throw new Error("Invalid report");
		const report = parseSupportReport(input);
		const text = serializeSupportReport(report);
		const result = await dialog.showSaveDialog({
			title: "Save diagnostic report",
			defaultPath: `discofish-report-${report.reportId}.json`,
			filters: [{ name: "Diagnostic report", extensions: ["json"] }],
		});
		if (result.canceled || !result.filePath) return "cancelled";
		await writeFile(result.filePath, text, { mode: 0o600 });
		return "saved";
	});
}
