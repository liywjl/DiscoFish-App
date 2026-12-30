import { EventEmitter } from "node:events";
import type { CaptureBackend, CaptureBackendEvents } from "./backend";

type Electron = typeof import("electron");

export class WindowsCaptureBackend
	extends EventEmitter<CaptureBackendEvents>
	implements CaptureBackend
{
	readonly capabilities = {
		sourceKinds: ["windows"],
		macosPermissions: false,
		headless: false,
	} as const;

	get isRunning(): boolean {
		return true;
	}

	start(): boolean {
		return true;
	}

	stop(): void {}

	prepareDesktopSession(): void {
		// Loaded here because the headless host imports this module too, and the
		// electron package downloads its binary the moment it's loaded under Node.
		// biome-ignore lint/style/noCommonJs: this must run before the first window.
		const { desktopCapturer, session } = require("electron") as Electron;
		session.defaultSession.setDisplayMediaRequestHandler(
			async (_request, callback) => {
				const sources = await desktopCapturer.getSources({ types: ["screen"] });
				const primaryDisplay = sources.find(
					(source) => source.display_id === "1",
				);
				const source = primaryDisplay ?? sources[0];
				if (!source) {
					callback({});
					return;
				}
				callback({ video: source, audio: "loopback" });
			},
			{ useSystemPicker: false },
		);
	}
}
