import type http from "node:http";
import type { Diagnostics } from "@discofish/protocol";
import type WebSocket from "ws";
import type { ChannelInput } from "../../../shared/channel-input";
import type { WindowInfo } from "../types";
import type { AudioProcessing } from "./audio-processing";
import type { ChannelMap } from "./channel-map";
import type { TimelineCounter } from "./timeline";

export type StreamState = {
	id: string;
	appName: string;
	appPid: number;
	clients: Set<WebSocket>;
};

export type ChannelState = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	inputs: string[]; // app names
	inputDetails?: ChannelInput[];
	streamIds: string[]; // active stream IDs
	clients: Set<WebSocket>; // listeners subscribed to this channel
};

export type ServerState = {
	port: number;
	windowsCache: WindowInfo[];
	appsCache: { pid: number; name: string; icon?: string }[];
	helperConnected: boolean;
	streams: Map<string, StreamState>;
	channels: ChannelMap;
	timelineFrameCounters: Map<string, TimelineCounter>;
};

export type ServerApi = {
	ready: Promise<void>;
	state: ServerState;
	httpServer: http.Server;
	close: () => Promise<void>;
	sendToHelper: (message: unknown) => void;
	broadcastError: (code: string, message: string) => void;
	/** The loopback port tunnels dial, once listening. */
	tunnelPort: () => number | undefined;
};

// Narrow view of P2PManager (lib/p2p.ts) the server needs for the
// /api/host/p2p endpoints. Kept structural so server.ts doesn't import the
// hyperdht-backed module.
type P2PControl = {
	getStatus(): P2PStatusPayload;
	enableHost(): Promise<P2PStatusPayload>;
	disableHost(): Promise<P2PStatusPayload>;
	resetPairingCode(): Promise<P2PStatusPayload>;
	isTunnelPort(port: number | undefined): boolean;
};

type P2PStatusPayload = {
	host: {
		enabled: boolean;
		pairingCode: string | null;
		/** Peers currently tunnelled in on the pairing code. */
		connectedPeers: number;
	};
};

export type CreateAudioServerOptions = {
	audioProcessing?: AudioProcessing;
	diagnostics?: Diagnostics;
	listenHost?: string;
	initialByteTimeoutMs?: number;
	listenerSettingsFile?: string;
	/** Keeps the https rescue certificate across launches. */
	certificateFile?: string;
	rendererDirectory?: string;
	macosPermissions?: boolean;
	deviceCapture?: boolean;
	platform?: NodeJS.Platform;
	port: number;
	onNeedHelper?: () => void;
	onHelperDisconnected?: () => void;
	p2p?: P2PControl;
	iroh?: Pick<
		import("../iroh-host").IrohHost,
		"getStatus" | "enable" | "disable" | "reset"
	>;
	/** Per-launch secret gating the host control API and capture-helper endpoint. */
	controlToken: string;
	/**
	 * Extra origins allowed to open the listener WebSocket, on top of same-origin.
	 * In development the host UI is served by Vite on 5173 while the socket lives
	 * on 3456, so that origin has to be named explicitly. Empty in production.
	 */
	devOrigins?: readonly string[];
};
