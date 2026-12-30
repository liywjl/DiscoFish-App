import { StyleSheet } from "react-native";
import { colors, fontSize, radius } from "../theme";

export const styles = StyleSheet.create({
	topBar: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: 8,
		paddingVertical: 8,
		paddingLeft: 16,
		paddingRight: 12,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: colors.divider,
	},
	brandRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
	},
	headerLogo: {
		width: 32,
		height: 32,
		borderRadius: 8,
	},
	headerActions: {
		flexDirection: "row",
		alignItems: "center",
		marginLeft: "auto",
		gap: 4,
	},
	disconnectButton: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		height: 40,
		paddingHorizontal: 14,
		borderRadius: radius.pill,
		backgroundColor: colors.surfaceBright,
	},
	disconnectText: {
		color: colors.text,
		fontSize: fontSize.caption,
		fontWeight: "600",
	},
	webview: {
		flex: 1,
		backgroundColor: colors.background,
	},
});
