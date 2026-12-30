import { Image, Text } from "react-native";
import appIcon from "../../assets/images/icon.png";
import { styles } from "./styles";

export function BrandHeader() {
	return (
		<>
			<Image source={appIcon} style={styles.logo} resizeMode="contain" />
			<Text style={styles.brandName}>DiscoFish</Text>
			<Text style={styles.tagline}>Join a silent disco</Text>
		</>
	);
}
