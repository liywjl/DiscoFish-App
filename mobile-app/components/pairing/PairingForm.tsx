import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import {
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	Text,
	View,
} from "react-native";
import { ErrorBanner } from "../ErrorBanner";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import type { ScreenProps } from "../types";
import { BrandHeader } from "./BrandHeader";
import { ConnectingCard } from "./ConnectingCard";
import { PairingCodeField } from "./PairingCodeField";
import { styles } from "./styles";

type PairingFormProps = ScreenProps & {
	error: string | null;
	code: string;
	connecting: boolean;
	onChangeCode: (code: string) => void;
	onScan: () => void;
	onConnect: () => void;
	onCancel: () => void;
};

export function PairingForm({
	supportReport,
	error,
	code,
	connecting,
	onChangeCode,
	onScan,
	onConnect,
	onCancel,
}: PairingFormProps) {
	return (
		<KeyboardAvoidingView
			style={sharedStyles.screen}
			behavior={Platform.OS === "ios" ? "padding" : undefined}
		>
			<ScrollView
				contentContainerStyle={styles.center}
				keyboardShouldPersistTaps="handled"
			>
				<BrandHeader />

				<View style={styles.actions}>
					{connecting ? (
						<ConnectingCard onCancel={onCancel} />
					) : (
						<>
							<Pressable
								accessibilityRole="button"
								style={sharedStyles.primaryButton}
								onPress={onScan}
							>
								<MaterialCommunityIcons
									name="qrcode-scan"
									size={22}
									color={colors.onAccent}
								/>
								<Text style={sharedStyles.primaryButtonText}>Scan QR code</Text>
							</Pressable>

							<View style={styles.dividerRow}>
								<View style={styles.dividerLine} />
								<Text style={styles.dividerText}>or</Text>
								<View style={styles.dividerLine} />
							</View>

							<PairingCodeField
								code={code}
								onChangeCode={onChangeCode}
								onConnect={onConnect}
							/>

							<Text style={styles.hint}>
								Your host finds the pairing code in the App tab of DiscoFish on
								their computer.
							</Text>
						</>
					)}
				</View>

				<View style={styles.errorSlot}>
					<ErrorBanner message={error} />
				</View>
			</ScrollView>
			<View style={sharedStyles.supportFooter}>{supportReport}</View>
		</KeyboardAvoidingView>
	);
}
