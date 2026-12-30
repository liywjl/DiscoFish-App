import { listenerSupportSource } from "./lib/support-report";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "@fontsource-variable/space-grotesk";
import "@fontsource/material-symbols-outlined/400.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { applyAccent, getAccent } from "./lib/accent";
import { installListenerDiagnostics } from "./lib/diagnostics";
import App from "./routes/App";
import "./styles.css";
import "react-tooltip/dist/react-tooltip.css";

installListenerDiagnostics();
Object.defineProperty(window, "discofishSupportSource", {
	value: listenerSupportSource,
	configurable: true,
});
applyAccent(getAccent());

// biome-ignore lint/style/noNonNullAssertion: root element always exists in index.html
ReactDOM.createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<BrowserRouter>
			<App />
		</BrowserRouter>
	</React.StrictMode>,
);
