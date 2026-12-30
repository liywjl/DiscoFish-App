import { Platform, StyleSheet } from "react-native";
import { colors, fontSize, radius } from "../theme";

export const styles = StyleSheet.create({
	center: {
		flexGrow: 1,
		justifyContent: "center",
		alignSelf: "center",
		width: "100%",
		maxWidth: 480,
		padding: 24,
	},
	logo: {
		width: 96,
		height: 96,
		alignSelf: "center",
		borderRadius: 22,
	},
	brandName: {
		marginTop: 16,
		fontSize: fontSize.brand,
		fontWeight: "700",
		letterSpacing: -0.6,
		color: colors.text,
		textAlign: "center",
	},
	tagline: {
		color: colors.textSecondary,
		fontSize: fontSize.control,
		textAlign: "center",
		marginTop: 6,
		marginBottom: 32,
	},
	actions: {
		minHeight: 240,
	},
	errorSlot: {
		minHeight: 72,
		marginTop: 8,
	},
	dividerRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		marginVertical: 20,
	},
	dividerLine: {
		flex: 1,
		height: 1,
		backgroundColor: colors.divider,
	},
	dividerText: {
		color: colors.textMuted,
		fontSize: fontSize.caption,
	},
	codeRow: {
		flexDirection: "row",
		gap: 8,
	},
	input: {
		flex: 1,
		minWidth: 0,
		height: 48,
		backgroundColor: colors.surface,
		color: colors.text,
		borderRadius: radius.control,
		borderWidth: 1,
		borderColor: colors.outline,
		paddingHorizontal: 14,
		fontSize: fontSize.caption,
		fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
	},
	joinButton: {
		width: 88,
		paddingHorizontal: 0,
	},
	hint: {
		color: colors.textMuted,
		fontSize: fontSize.caption,
		lineHeight: 19,
		textAlign: "center",
		marginTop: 24,
	},
	connectingCard: {
		gap: 20,
		padding: 20,
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.outline,
		backgroundColor: colors.surface,
	},
	connectingStatus: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 12,
	},
	connectingText: {
		color: colors.text,
		fontSize: fontSize.control,
		fontWeight: "600",
	},
});
