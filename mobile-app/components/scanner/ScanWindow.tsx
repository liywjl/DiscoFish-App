import { View } from "react-native";
import { styles } from "./styles";

export function ScanWindow({ size }: { size: number }) {
	return (
		<View style={[styles.window, { width: size, height: size }]}>
			<View style={[styles.corner, styles.cornerTopLeft]} />
			<View style={[styles.corner, styles.cornerTopRight]} />
			<View style={[styles.corner, styles.cornerBottomLeft]} />
			<View style={[styles.corner, styles.cornerBottomRight]} />
		</View>
	);
}
