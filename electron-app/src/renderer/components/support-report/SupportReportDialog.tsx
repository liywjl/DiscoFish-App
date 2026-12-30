import {
	SUPPORT_SYMPTOMS,
	type SupportReport,
	type SupportSymptom,
	serializeSupportReport,
} from "@discofish/protocol";
import { useState } from "react";
import { getHostBridge } from "../../lib/host-api";
import {
	collectSupportReport,
	downloadSupportReport,
} from "../../lib/support-report";
import { Modal } from "../Modal";
import { CollectedReport } from "./CollectedReport";

const SUPPORT_PANEL =
	"w-[min(640px,94vw)] max-w-none max-h-[90vh] overflow-y-auto rounded-xl border border-outline-variant bg-surface-low p-5 backdrop:bg-black/70";

async function saveReport(text: string, reportId: string) {
	const saveNative = getHostBridge()?.saveSupportReport;
	if (!saveNative) {
		downloadSupportReport(text, reportId);
		return "Download requested. Attach the JSON file to your GitHub issue.";
	}
	const result = await saveNative(text);
	return result === "saved"
		? "Report saved. Attach it to your GitHub issue."
		: "Save cancelled.";
}

export function SupportReportDialog({ onClose }: { onClose: () => void }) {
	const [report, setReport] = useState<SupportReport | null>(null);
	const [symptom, setSymptom] = useState<SupportSymptom>("other");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");
	const text = report ? serializeSupportReport(report) : "";

	async function collect() {
		setBusy(true);
		setReport(null);
		setMessage("");
		try {
			setReport(await collectSupportReport(symptom));
		} catch {
			setMessage("Could not collect diagnostics. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	async function save() {
		if (!report) return;
		setBusy(true);
		setMessage("");
		try {
			setMessage(await saveReport(text, report.reportId));
		} catch {
			setMessage(
				"Could not save the report. The preview is still available to copy.",
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<Modal
			labelledBy="support-title"
			onClose={onClose}
			className={SUPPORT_PANEL}
		>
			<div className="flex items-center justify-between gap-3">
				<h2 id="support-title" className="text-lg font-semibold">
					Report a problem
				</h2>
				<button
					type="button"
					disabled={busy}
					onClick={onClose}
					aria-label="Close support report"
				>
					Close
				</button>
			</div>
			<p className="mt-3 text-sm text-on-surface-variant">
				Collect recent connection, playback and capture events plus app and
				platform versions. No audio, pairing codes, addresses, device names or
				raw console logs are included.
			</p>
			<p className="mt-2 text-sm text-on-surface-variant">
				Nothing is uploaded. Collect before restarting: only recent events from
				this session are available.
			</p>
			<label className="mt-4 block text-sm">
				What went wrong?
				<select
					className="ml-3 rounded bg-surface-high p-2"
					value={symptom}
					disabled={busy}
					onChange={(event) => {
						setSymptom(event.target.value as SupportSymptom);
						setReport(null);
						setMessage("");
					}}
				>
					{SUPPORT_SYMPTOMS.map((value) => (
						<option key={value} value={value}>
							{value.replaceAll("-", " ")}
						</option>
					))}
				</select>
			</label>
			<button
				type="button"
				className="mt-4 rounded bg-primary px-4 py-2 text-on-primary"
				disabled={busy}
				onClick={() => void collect()}
			>
				{busy ? "Working…" : "Collect diagnostics"}
			</button>
			{report && (
				<CollectedReport
					report={report}
					text={text}
					busy={busy}
					onSave={() => void save()}
				/>
			)}
			{message && (
				<p role="status" className="mt-3 text-sm">
					{message}
				</p>
			)}
		</Modal>
	);
}
