import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { ComponentProps } from "react";
import { Text, View } from "react-native";
import { colors } from "../theme";
import { styles } from "./styles";

type FactProps = {
	icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
	children: string;
};

export function Fact({ icon, children }: FactProps) {
	return (
		<View style={styles.factRow}>
			<MaterialCommunityIcons
				name={icon}
				size={20}
				color={colors.textSecondary}
			/>
			<Text style={styles.factText}>{children}</Text>
		</View>
	);
}
