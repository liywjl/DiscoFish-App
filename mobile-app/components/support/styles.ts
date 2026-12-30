import { Platform, StyleSheet } from "react-native";
import { colors, fontSize, radius } from "../theme";

export const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: colors.background },
	content: {
		alignSelf: "center",
		width: "100%",
		maxWidth: 560,
		padding: 20,
		gap: 20,
	},
	heading: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	title: {
		color: colors.text,
		fontSize: fontSize.title,
		fontWeight: "700",
	},
	sectionTitle: {
		color: colors.text,
		fontSize: fontSize.control,
		fontWeight: "700",
	},
	section: { gap: 12 },
	card: {
		gap: 12,
		padding: 16,
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.outline,
		backgroundColor: colors.surface,
	},
	factRow: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: 10,
	},
	factText: {
		flex: 1,
		color: colors.textSecondary,
		fontSize: fontSize.body,
		lineHeight: 21,
	},
	body: {
		color: colors.textSecondary,
		fontSize: fontSize.body,
		lineHeight: 21,
	},
	options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	choice: {
		height: 40,
		justifyContent: "center",
		paddingHorizontal: 16,
		borderRadius: radius.pill,
		borderWidth: 1,
		borderColor: colors.outline,
		backgroundColor: colors.surface,
	},
	choiceSelected: {
		borderColor: colors.accent,
		backgroundColor: colors.accentSurface,
	},
	choiceText: {
		color: colors.text,
		fontSize: fontSize.body,
		fontWeight: "600",
	},
	linkRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		minHeight: 44,
	},
	link: {
		color: colors.accent,
		fontSize: fontSize.body,
		fontWeight: "600",
	},
	code: {
		color: colors.textSecondary,
		fontSize: 11,
		lineHeight: 16,
		fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
	},
});
