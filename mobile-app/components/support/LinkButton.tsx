import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { ComponentProps } from "react";
import { Pressable, Text } from "react-native";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import { styles } from "./styles";

type LinkButtonProps = {
	icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
	label: string;
	role?: "button" | "link";
	quiet?: boolean;
	disabled?: boolean;
	onPress: () => void;
};

export function LinkButton({
	icon,
	label,
	role = "button",
	quiet = false,
	disabled = false,
	onPress,
}: LinkButtonProps) {
	const tone = quiet ? colors.textSecondary : colors.accent;

	return (
		<Pressable
			accessibilityRole={role}
			disabled={disabled}
			style={[styles.linkRow, disabled && sharedStyles.disabled]}
			onPress={onPress}
		>
			<MaterialCommunityIcons name={icon} size={20} color={tone} />
			<Text style={[styles.link, { color: tone }]}>{label}</Text>
		</Pressable>
	);
}
