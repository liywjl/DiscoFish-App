import { StyleSheet } from "react-native";
import { colors, fontSize } from "../theme";

const CORNER_LENGTH = 36;
const CORNER_THICKNESS = 4;
const CORNER_RADIUS = 20;

export const styles = StyleSheet.create({
	overlay: {
		...StyleSheet.absoluteFillObject,
	},
	shade: {
		flex: 1,
		backgroundColor: colors.scrim,
	},
	instructions: {
		alignItems: "center",
		justifyContent: "flex-end",
		paddingHorizontal: 32,
		paddingBottom: 24,
	},
	title: {
		color: colors.text,
		fontSize: fontSize.title,
		fontWeight: "700",
		textAlign: "center",
	},
	hint: {
		color: colors.text,
		fontSize: fontSize.body,
		lineHeight: 21,
		textAlign: "center",
		marginTop: 6,
	},
	windowRow: {
		flexDirection: "row",
	},
	window: {
		backgroundColor: "transparent",
	},
	corner: {
		position: "absolute",
		width: CORNER_LENGTH,
		height: CORNER_LENGTH,
		borderColor: colors.accent,
	},
	cornerTopLeft: {
		top: 0,
		left: 0,
		borderTopWidth: CORNER_THICKNESS,
		borderLeftWidth: CORNER_THICKNESS,
		borderTopLeftRadius: CORNER_RADIUS,
	},
	cornerTopRight: {
		top: 0,
		right: 0,
		borderTopWidth: CORNER_THICKNESS,
		borderRightWidth: CORNER_THICKNESS,
		borderTopRightRadius: CORNER_RADIUS,
	},
	cornerBottomLeft: {
		bottom: 0,
		left: 0,
		borderBottomWidth: CORNER_THICKNESS,
		borderLeftWidth: CORNER_THICKNESS,
		borderBottomLeftRadius: CORNER_RADIUS,
	},
	cornerBottomRight: {
		bottom: 0,
		right: 0,
		borderBottomWidth: CORNER_THICKNESS,
		borderRightWidth: CORNER_THICKNESS,
		borderBottomRightRadius: CORNER_RADIUS,
	},
	feedback: {
		paddingHorizontal: 24,
		paddingTop: 24,
	},
	close: {
		position: "absolute",
		top: 12,
		right: 12,
		backgroundColor: colors.scrim,
	},
	support: {
		position: "absolute",
		right: 12,
		bottom: 12,
	},
});
