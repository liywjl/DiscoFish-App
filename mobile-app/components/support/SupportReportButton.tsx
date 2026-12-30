import type { SupportSource } from "@discofish/protocol";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSupportReport } from "../../hooks/useSupportReport";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import { Fact } from "./Fact";
import { LinkButton } from "./LinkButton";
import { ReportReview } from "./ReportReview";
import { SymptomPicker } from "./SymptomPicker";
import { styles } from "./styles";

export function SupportReportButton({
	collectListener,
}: {
	collectListener: () => Promise<SupportSource>;
}) {
	const [open, setOpen] = useState(false);
	const supportReport = useSupportReport(collectListener);
	const { report, busy, message } = supportReport;
	const collectStyle = report
		? sharedStyles.secondaryButton
		: sharedStyles.primaryButton;
	const collectTextStyle = report
		? sharedStyles.secondaryButtonText
		: sharedStyles.primaryButtonText;
	const collectLabel = report ? "Collect again" : "Collect diagnostics";

	return (
		<>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Report a problem"
				style={sharedStyles.iconButton}
				onPress={() => setOpen(true)}
			>
				<MaterialCommunityIcons
					name="bug-outline"
					size={22}
					color={colors.textSecondary}
				/>
			</Pressable>
			<Modal
				visible={open}
				animationType="slide"
				supportedOrientations={[
					"portrait",
					"portrait-upside-down",
					"landscape-left",
					"landscape-right",
				]}
				onRequestClose={() => setOpen(false)}
			>
				<SafeAreaView style={styles.page}>
					<ScrollView
						style={styles.page}
						contentContainerStyle={styles.content}
					>
						<View style={styles.heading}>
							<Text style={styles.title}>Report a problem</Text>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Close"
								style={sharedStyles.iconButton}
								onPress={() => setOpen(false)}
							>
								<MaterialCommunityIcons
									name="close"
									size={24}
									color={colors.text}
								/>
							</Pressable>
						</View>

						{report && (
							<ReportReview
								report={report}
								reportJson={supportReport.reportJson}
								busy={busy}
								previewing={supportReport.previewing}
								onTogglePreview={supportReport.togglePreview}
								onShare={() => void supportReport.share()}
								onOpenIssue={supportReport.openIssue}
							/>
						)}

						<View style={styles.card}>
							<Fact icon="clipboard-pulse-outline">
								Collects recent playback, connection and app events, with
								platform versions.
							</Fact>
							<Fact icon="shield-lock-outline">
								No audio, pairing codes, addresses, device names or raw console
								logs.
							</Fact>
							<Fact icon="cloud-off-outline">
								Nothing is uploaded automatically.
							</Fact>
							<Fact icon="restart-alert">
								Collect before restarting. Host diagnostics are collected
								separately on the host computer.
							</Fact>
						</View>

						<SymptomPicker
							selected={supportReport.symptom}
							disabled={busy}
							onSelect={supportReport.chooseSymptom}
						/>

						<Pressable
							accessibilityRole="button"
							disabled={busy}
							style={[collectStyle, busy && sharedStyles.disabled]}
							onPress={() => void supportReport.collect()}
						>
							<Text style={collectTextStyle}>
								{busy ? "Working…" : collectLabel}
							</Text>
						</Pressable>

						{message ? (
							<Text accessibilityLiveRegion="polite" style={styles.body}>
								{message}
							</Text>
						) : null}

						<LinkButton
							icon="trash-can-outline"
							label="Clear report and temporary copy"
							quiet
							disabled={busy}
							onPress={supportReport.clear}
						/>
					</ScrollView>
				</SafeAreaView>
			</Modal>
		</>
	);
}
