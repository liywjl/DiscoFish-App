import path from "node:path";
import type { Diagnostics } from "@discofish/protocol";
import { createAudioServer } from "../server/audio-server";
import type { CaptureBackend } from "./recorders";
import { IrohHost } from "./remote-access/iroh-host";
import { P2PManager } from "./remote-access/p2p";

type HostErrorCode =
	| "audio_helper_missing"
	| "audio_helper_crash"
	| "p2p_error"
	| "iroh_error";

export type HostRuntimeOptions = {
	port: number;
	controlToken: string;
	configDirectory: string;
	capture: CaptureBackend;
	p2p: boolean;
	iroh: { executable: string | null } | null;
	onError: (code: HostErrorCode, message: string) => void;
	diagnostics?: Diagnostics;
	rendererDirectory?: string;
	devOrigins?: readonly string[];
	onCaptureRequested?: () => void;
	onHelperDisconnected?: () => void;
};

export type HostRuntime = {
	server: ReturnType<typeof createAudioServer>;
	capture: CaptureBackend;
	p2p?: P2PManager;
	iroh?: IrohHost;
	close(): Promise<void>;
};

function createP2P({
	port,
	configDirectory,
	diagnostics,
	onError,
}: HostRuntimeOptions): P2PManager {
	const p2p = new P2PManager({
		diagnostics,
		serverPort: port,
		configDir: configDirectory,
	});
	p2p.on("error", (message: string) => onError("p2p_error", message));
	return p2p;
}

function createIroh(
	{ configDirectory, onError }: HostRuntimeOptions,
	executable: string | null,
	tunnelPort: () => number,
): IrohHost {
	return new IrohHost({
		port: tunnelPort,
		configDirectory,
		executable,
		onError: (message) => onError("iroh_error", message),
	});
}

export function createHostRuntime(options: HostRuntimeOptions): HostRuntime {
	const { capture, onError } = options;
	capture.on("error", (message) => onError("audio_helper_missing", message));
	capture.on("crashed", (message) => onError("audio_helper_crash", message));
	const p2p = options.p2p ? createP2P(options) : undefined;
	// Iroh starts once the server is listening, so its tunnel port is known.
	const iroh = options.iroh
		? createIroh(
				options,
				options.iroh.executable,
				() => server.tunnelPort() ?? options.port,
			)
		: undefined;
	const server = createAudioServer({
		diagnostics: options.diagnostics,
		listenerSettingsFile: path.join(
			options.configDirectory,
			"listener-settings.json",
		),
		certificateFile: path.join(options.configDirectory, "listener-tls.json"),
		port: options.port,
		controlToken: options.controlToken,
		rendererDirectory: options.rendererDirectory,
		devOrigins: options.devOrigins,
		macosPermissions: capture.capabilities.macosPermissions,
		deviceCapture: capture.capabilities.sourceKinds.includes("devices"),
		onNeedHelper: () => {
			options.onCaptureRequested?.();
			capture.start();
		},
		onHelperDisconnected: options.onHelperDisconnected,
		p2p,
		iroh,
	});

	let closing: Promise<void> | undefined;
	async function shutDown() {
		capture.stop();
		// P2P can wait seconds on the network, and a reopen needs the port now.
		await Promise.all([server.close(), iroh?.close(), p2p?.destroy()]);
	}

	return {
		server,
		capture,
		p2p,
		iroh,
		close() {
			closing ??= shutDown();
			return closing;
		},
	};
}
