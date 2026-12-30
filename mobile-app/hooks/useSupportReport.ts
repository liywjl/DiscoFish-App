import {
	createSupportReport,
	SUPPORT_ISSUE_URL,
	type SupportReport,
	type SupportSource,
	type SupportSymptom,
	sanitizeSnapshot,
	serializeSupportReport,
} from "@discofish/protocol";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { Linking, Platform } from "react-native";
import { mobileDiagnostics } from "../lib/diagnostics";

const REPORT_FILE_NAME = "discofish-support-report.json";

function mobileSupportSource(): SupportSource {
	return {
		role: "mobile",
		availability: "available",
		snapshot: sanitizeSnapshot(mobileDiagnostics.snapshot()),
		environment: {
			appVersion: Constants.expoConfig?.version ?? "unknown",
			platform: Platform.OS,
			osVersion: String(Platform.Version),
			architecture: "unknown",
			runtime: "react-native",
			runtimeVersion: Object.values(Platform.constants.reactNativeVersion).join(
				".",
			),
		},
	};
}

async function shareReportFile(reportJson: string) {
	const file = new File(Paths.cache, REPORT_FILE_NAME);
	file.create({ overwrite: true });
	file.write(reportJson);
	await Sharing.shareAsync(file.uri, {
		mimeType: "application/json",
		UTI: "public.json",
		dialogTitle: "Save or share diagnostic report",
	});
}

function deleteReportFile() {
	const file = new File(Paths.cache, REPORT_FILE_NAME);
	if (file.exists) file.delete();
}

export function useSupportReport(
	collectListener: () => Promise<SupportSource>,
) {
	const [report, setReport] = useState<SupportReport | null>(null);
	const [symptom, setSymptom] = useState<SupportSymptom>("other");
	const [busy, setBusy] = useState(false);
	const [previewing, setPreviewing] = useState(false);
	const [message, setMessage] = useState("");
	const reportJson = report ? serializeSupportReport(report) : "";

	async function whileBusy(task: () => Promise<void>, failureMessage: string) {
		setBusy(true);
		setMessage("");
		try {
			await task();
		} catch {
			setMessage(failureMessage);
		} finally {
			setBusy(false);
		}
	}

	function collect() {
		setReport(null);
		return whileBusy(async () => {
			const mobile = mobileSupportSource();
			const listener = await collectListener();
			setReport(
				createSupportReport(
					[mobile, listener, { role: "host", availability: "not-collected" }],
					symptom,
				),
			);
		}, "Could not collect the report. Please try again.");
	}

	function share() {
		return whileBusy(async () => {
			if (!(await Sharing.isAvailableAsync())) {
				setMessage(
					"File sharing is unavailable. You can copy the JSON preview.",
				);
				return;
			}
			await shareReportFile(reportJson);
			setMessage(
				"Sharing closed. Nothing is uploaded to GitHub automatically. Attach the saved file to your issue.",
			);
		}, "Could not share the report. The JSON preview is still available to copy.");
	}

	function clear() {
		try {
			deleteReportFile();
		} catch {
			setMessage("Could not delete the temporary copy. Please try again.");
			return;
		}
		setReport(null);
		setMessage(
			"Report cleared. Files you saved or shared elsewhere are unchanged.",
		);
	}

	function chooseSymptom(value: SupportSymptom) {
		setSymptom(value);
		setReport(null);
		setMessage("");
	}

	function openIssue() {
		Linking.openURL(SUPPORT_ISSUE_URL).catch(() =>
			setMessage(
				"Could not open GitHub. Please open the DiscoFish repository issue tracker in your browser.",
			),
		);
	}

	return {
		report,
		reportJson,
		symptom,
		busy,
		previewing,
		message,
		collect,
		share,
		clear,
		chooseSymptom,
		openIssue,
		togglePreview: () => setPreviewing(!previewing),
	};
}
