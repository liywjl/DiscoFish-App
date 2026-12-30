import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Image, Pressable, Text, View } from "react-native";
import appIcon from "../../assets/images/icon.png";
import { sharedStyles } from "../styles";
import { colors } from "../theme";
import type { ScreenProps } from "../types";
import { ListenerWebView } from "./ListenerWebView";
import { styles } from "./styles";
import type { ListenerWebViewProps } from "./types";

type ListeningScreenProps = ScreenProps &
	ListenerWebViewProps & {
		onDisconnect: () => void;
	};

export function ListeningScreen({
	supportReport,
	onDisconnect,
	...webViewProps
}: ListeningScreenProps) {
	return (
		<View style={sharedStyles.screen}>
			<View style={styles.topBar}>
				<View style={styles.brandRow}>
					<Image
						source={appIcon}
						style={styles.headerLogo}
						resizeMode="contain"
					/>
					<Text style={sharedStyles.brandName}>DiscoFish</Text>
				</View>
				<View style={styles.headerActions}>
					{supportReport}
					<Pressable
						accessibilityRole="button"
						onPress={onDisconnect}
						style={styles.disconnectButton}
					>
						<MaterialCommunityIcons
							name="logout"
							size={18}
							color={colors.text}
						/>
						<Text style={styles.disconnectText}>Disconnect</Text>
					</Pressable>
				</View>
			</View>
			<ListenerWebView {...webViewProps} />
		</View>
	);
}
