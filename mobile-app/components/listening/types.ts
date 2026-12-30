import type { RefObject } from "react";
import type { WebView } from "react-native-webview";

export type ListenerWebViewProps = {
	port: number;
	pairingCode: string;
	webview: RefObject<WebView | null>;
	onReportMessage: (text: string) => void;
	onConnectionFailed: (message: string) => void;
};
