import type { SupportReport, SupportSource } from "@discofish/protocol";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Pressable, Text, View } from "react-native";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import { Fact } from "./Fact";
import { LinkButton } from "./LinkButton";
import { styles } from "./styles";

type ReportReviewProps = {
	report: SupportReport;
	reportJson: string;
	busy: boolean;
	previewing: boolean;
	onTogglePreview: () => void;
	onShare: () => void;
	onOpenIssue: () => void;
};

function describeSource(source: SupportSource) {
	const summary = `${source.role}: ${source.availability} `;
	if (!source.snapshot) return summary;
	return `${summary}· ${source.snapshot.events.length} events · ${source.snapshot.evicted} older events discarded`;
}

export function ReportReview({
	report,
	reportJson,
	busy,
	previewing,
	onTogglePreview,
	onShare,
	onOpenIssue,
}: ReportReviewProps) {
	return (
		<View style={styles.card}>
			<Text style={styles.sectionTitle}>
				Review report · {Math.ceil(reportJson.length / 1024)} KiB
			</Text>
			{report.sources.map((source) => (
				<Text key={source.role} style={styles.body}>
					{describeSource(source)}
				</Text>
			))}
			<LinkButton
				icon={previewing ? "eye-off-outline" : "eye-outline"}
				label={`${previewing ? "Hide" : "View"} exact JSON`}
				onPress={onTogglePreview}
			/>
			{previewing && (
				<Text selectable style={styles.code}>
					{reportJson}
				</Text>
			)}
			<Pressable
				accessibilityRole="button"
				disabled={busy}
				style={[sharedStyles.primaryButton, busy && sharedStyles.disabled]}
				onPress={onShare}
			>
				<MaterialCommunityIcons
					name="export-variant"
					size={20}
					color={colors.onAccent}
				/>
				<Text style={sharedStyles.primaryButtonText}>Save or share report</Text>
			</Pressable>
			<LinkButton
				icon="open-in-new"
				label="Open GitHub issue"
				role="link"
				onPress={onOpenIssue}
			/>
			<Fact icon="paperclip">
				Attach the JSON file and describe what happened. No ZIP is needed.
			</Fact>
			<Fact icon="earth">Attachments on public issues are public.</Fact>
			<Fact icon="file-clock-outline">
				Sharing keeps one temporary copy in the app cache.
			</Fact>
		</View>
	);
}
