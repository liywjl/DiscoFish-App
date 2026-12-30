import { Linking, Platform } from "react-native";
import { WebView } from "react-native-webview";
import { isExternalLinkClick } from "../../lib/external-link";
import { bridgeOrigin, isBridgeUrl } from "../../lib/webview-origin";
import { styles } from "./styles";
import type { ListenerWebViewProps } from "./types";

type NavigationRequest = { url: string; navigationType?: string };

function openExternalLinkClick(request: NavigationRequest) {
	if (isExternalLinkClick(request, Platform.OS)) {
		Linking.openURL(request.url).catch(() => {});
	}
}

export function ListenerWebView({
	port,
	pairingCode,
	webview,
	onReportMessage,
	onConnectionFailed,
}: ListenerWebViewProps) {
	const origin = bridgeOrigin(port);
	const listenerUrl = `${origin}/#pairingCode=${pairingCode}`;
	const isListenerPage = (url: string) =>
		url === listenerUrl || url === `${origin}/`;

	return (
		<WebView
			ref={webview}
			onMessage={(event) => {
				if (isBridgeUrl(event.nativeEvent.url, port))
					onReportMessage(event.nativeEvent.data);
			}}
			style={styles.webview}
			source={{ uri: listenerUrl }}
			// The listener page needs autoplaying WebAudio to stream.
			mediaPlaybackRequiresUserAction={false}
			allowsInlineMediaPlayback
			// Host-controlled content must stay on this phone's bridge origin unless the listener opens the DiscoFish site.
			originWhitelist={["*"]}
			onShouldStartLoadWithRequest={(request) => {
				if (isBridgeUrl(request.url, port)) return true;
				openExternalLinkClick(request);
				return false;
			}}
			// No window.open, no second WebView, no reaching the filesystem.
			setSupportMultipleWindows={false}
			javaScriptCanOpenWindowsAutomatically={false}
			allowFileAccess={false}
			allowFileAccessFromFileURLs={false}
			allowUniversalAccessFromFileURLs={false}
			onHttpError={(event) => {
				if (!isListenerPage(event.nativeEvent.url)) return;
				onConnectionFailed(
					"The host could not load the listener page. Ask the host to restart DiscoFish, then reconnect.",
				);
			}}
			onError={() => onConnectionFailed("Lost connection to the host")}
		/>
	);
}
