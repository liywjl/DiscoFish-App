import { Pressable, Text, TextInput, View } from "react-native";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import { styles } from "./styles";

type PairingCodeFieldProps = {
	code: string;
	onChangeCode: (code: string) => void;
	onConnect: () => void;
};

export function PairingCodeField({
	code,
	onChangeCode,
	onConnect,
}: PairingCodeFieldProps) {
	const hasCode = code.trim() !== "";

	return (
		<View style={styles.codeRow}>
			<TextInput
				style={styles.input}
				accessibilityLabel="Pairing code"
				placeholder="Paste a pairing code"
				placeholderTextColor={colors.textMuted}
				value={code}
				onChangeText={onChangeCode}
				onSubmitEditing={onConnect}
				returnKeyType="go"
				autoCapitalize="none"
				autoCorrect={false}
				spellCheck={false}
			/>
			<Pressable
				accessibilityRole="button"
				style={[
					sharedStyles.secondaryButton,
					styles.joinButton,
					!hasCode && sharedStyles.disabled,
				]}
				disabled={!hasCode}
				onPress={onConnect}
			>
				<Text style={sharedStyles.secondaryButtonText}>Join</Text>
			</Pressable>
		</View>
	);
}
