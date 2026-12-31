import { listenerSupportSource } from "./support-report/support-report";
import "@fontsource-variable/space-grotesk";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installListenerDiagnostics } from "./support-report/diagnostics";
import { applyAccent, getAccent } from "./ui/accent";
import "./styles.css";

installListenerDiagnostics();
Object.defineProperty(window, "discofishSupportSource", {
	value: listenerSupportSource,
	configurable: true,
});
applyAccent(getAccent());

// biome-ignore lint/style/noNonNullAssertion: root element always exists in index.html
ReactDOM.createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<App />
	</React.StrictMode>,
);
