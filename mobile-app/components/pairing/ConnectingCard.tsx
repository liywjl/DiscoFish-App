import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import { styles } from "./styles";

export function ConnectingCard({ onCancel }: { onCancel: () => void }) {
	return (
		<View style={styles.connectingCard} accessibilityLiveRegion="polite">
			<View style={styles.connectingStatus}>
				<ActivityIndicator color={colors.accent} />
				<Text style={styles.connectingText}>Connecting to the host…</Text>
			</View>
			<Pressable
				accessibilityRole="button"
				style={sharedStyles.secondaryButton}
				onPress={onCancel}
			>
				<Text style={sharedStyles.secondaryButtonText}>Cancel</Text>
			</Pressable>
		</View>
	);
}
