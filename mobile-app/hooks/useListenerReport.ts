import {
	SUPPORT_REPORT_LIMIT,
	type SupportSource,
	sanitizeSource,
} from "@discofish/protocol";
import { useEffect, useRef } from "react";
import type { WebView } from "react-native-webview";

const UNAVAILABLE: SupportSource = {
	role: "listener",
	availability: "unavailable",
};

export function useListenerReport() {
	const webview = useRef<WebView>(null);
	const pending = useRef<{
		id: string;
		finish: (source: SupportSource) => void;
	} | null>(null);
	function receive(text: string) {
		if (!pending.current || text.length > SUPPORT_REPORT_LIMIT) return;
		try {
			const message = JSON.parse(text);
			if (
				message.type !== "discofish-support" ||
				message.id !== pending.current.id
			)
				return;
			const source = sanitizeSource(message.source);
			if (source.role === "listener") pending.current.finish(source);
		} catch {
			pending.current?.finish(UNAVAILABLE);
		}
	}
	function collect(): Promise<SupportSource> {
		pending.current?.finish(UNAVAILABLE);
		if (!webview.current) return Promise.resolve(UNAVAILABLE);
		return new Promise((resolve) => {
			const id = `report-${Date.now()}-${Math.random().toString(36).slice(2)}`;
			const timer = setTimeout(
				() => pending.current?.finish(UNAVAILABLE),
				2000,
			);
			pending.current = {
				id,
				finish: (source) => {
					clearTimeout(timer);
					pending.current = null;
					resolve(source);
				},
			};
			try {
				webview.current?.injectJavaScript(
					`window.ReactNativeWebView.postMessage(JSON.stringify({type:'discofish-support',id:${JSON.stringify(id)},source:window.discofishSupportSource ? window.discofishSupportSource() : null}));true;`,
				);
			} catch {
				pending.current.finish(UNAVAILABLE);
			}
		});
	}
	useEffect(() => () => pending.current?.finish(UNAVAILABLE), []);
	return { webview, receive, collect };
}
