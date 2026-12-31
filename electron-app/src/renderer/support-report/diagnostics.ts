import { createDiagnostics } from "@discofish/protocol";

export const listenerDiagnostics = createDiagnostics();

export function installListenerDiagnostics() {
	Object.defineProperty(window, "discofishDiagnostics", {
		value: Object.freeze({ snapshot: () => listenerDiagnostics.snapshot() }),
		configurable: true,
	});
	window.addEventListener("error", () =>
		listenerDiagnostics.record("renderer.error"),
	);
	window.addEventListener("unhandledrejection", () =>
		listenerDiagnostics.record("renderer.rejection"),
	);
}
