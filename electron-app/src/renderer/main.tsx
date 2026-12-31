import { listenerSupportSource } from "./lib/support-report";
import "@fontsource-variable/space-grotesk";
import React from "react";
import ReactDOM from "react-dom/client";
import { applyAccent, getAccent } from "./lib/accent";
import { installListenerDiagnostics } from "./lib/diagnostics";
import App from "./routes/App";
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
