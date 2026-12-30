import { Slot } from "expo-router";
import { StatusBar } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { sharedStyles } from "../components/styles";

export default function RootLayout() {
	return (
		<SafeAreaView style={sharedStyles.screen}>
			<StatusBar barStyle="light-content" />
			<Slot />
		</SafeAreaView>
	);
}
