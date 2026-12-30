import { StyleSheet } from "react-native";
import { colors, fontSize, radius, TOUCH_TARGET } from "./theme";

export const sharedStyles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: colors.background,
	},
	brandName: {
		fontSize: fontSize.title,
		fontWeight: "700",
		letterSpacing: -0.4,
		color: colors.text,
	},
	supportFooter: {
		alignSelf: "flex-end",
		marginRight: 12,
		marginBottom: 12,
	},
	iconButton: {
		width: TOUCH_TARGET,
		height: TOUCH_TARGET,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: radius.pill,
	},
	primaryButton: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 10,
		height: 56,
		borderRadius: radius.control,
		backgroundColor: colors.accent,
	},
	primaryButtonText: {
		color: colors.onAccent,
		fontSize: fontSize.control,
		fontWeight: "700",
	},
	secondaryButton: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 8,
		height: 48,
		paddingHorizontal: 20,
		borderRadius: radius.control,
		backgroundColor: colors.surfaceBright,
	},
	secondaryButtonText: {
		color: colors.text,
		fontSize: fontSize.body,
		fontWeight: "600",
	},
	disabled: {
		opacity: 0.4,
	},
	errorBanner: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		backgroundColor: colors.dangerSurface,
		borderColor: colors.dangerOutline,
		borderWidth: 1,
		borderRadius: radius.control,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	errorText: {
		flex: 1,
		color: colors.danger,
		fontSize: fontSize.body,
		lineHeight: 20,
	},
});
