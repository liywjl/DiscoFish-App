import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { type BarcodeScanningResult, CameraView } from "expo-camera";
import {
	Pressable,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { ErrorBanner } from "../ErrorBanner";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import type { ScreenProps } from "../types";
import { ScanWindow } from "./ScanWindow";
import { styles } from "./styles";

type ScannerScreenProps = ScreenProps & {
	error: string | null;
	onBarcodeScanned: (result: BarcodeScanningResult) => void;
	onCancel: () => void;
};

const LARGEST_WINDOW = 280;
const WINDOW_SHARE_OF_SCREEN = 0.6;

export function ScannerScreen({
	supportReport,
	error,
	onBarcodeScanned,
	onCancel,
}: ScannerScreenProps) {
	const { width, height } = useWindowDimensions();
	const windowSize = Math.min(
		LARGEST_WINDOW,
		Math.min(width, height) * WINDOW_SHARE_OF_SCREEN,
	);

	return (
		<View style={sharedStyles.screen}>
			<CameraView
				style={StyleSheet.absoluteFill}
				facing="back"
				barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
				onBarcodeScanned={onBarcodeScanned}
			/>

			<View style={styles.overlay}>
				<View style={[styles.shade, styles.instructions]}>
					<Text style={styles.title}>Scan the pairing QR</Text>
					<Text style={styles.hint}>
						Point at the App pairing QR on your host’s screen.
					</Text>
				</View>
				<View style={styles.windowRow}>
					<View style={styles.shade} />
					<ScanWindow size={windowSize} />
					<View style={styles.shade} />
				</View>
				<View style={[styles.shade, styles.feedback]}>
					<ErrorBanner message={error} />
				</View>
			</View>

			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Close scanner"
				style={[sharedStyles.iconButton, styles.close]}
				onPress={onCancel}
			>
				<MaterialCommunityIcons name="close" size={24} color={colors.text} />
			</Pressable>
			<View style={styles.support}>{supportReport}</View>
		</View>
	);
}
