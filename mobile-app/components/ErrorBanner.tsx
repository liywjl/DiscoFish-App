import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Text, View } from "react-native";
import { sharedStyles } from "./styles";
import { colors } from "./theme";

export function ErrorBanner({ message }: { message: string | null }) {
	if (!message) return null;
	return (
		<View style={sharedStyles.errorBanner} accessibilityRole="alert">
			<MaterialCommunityIcons
				name="alert-circle-outline"
				size={20}
				color={colors.danger}
			/>
			<Text style={sharedStyles.errorText}>{message}</Text>
		</View>
	);
}
