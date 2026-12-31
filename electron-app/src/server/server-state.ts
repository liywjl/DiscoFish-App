import type http from "node:http";
import type { Diagnostics } from "@discofish/protocol";
import type WebSocket from "ws";
import type { ChannelInput } from "../shared/channel-input";
import type { P2PHostStatus } from "../shared/host-payloads";
import type { IrohNetwork, IrohStatus } from "../shared/iroh";
import type { AudioProcessing } from "./audio/audio-processing";
import type { ChannelMap } from "./channels/channel-map";

export type StreamState = {
	id: string;
	appName: string;
	appPid: number;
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
	helperConnected: boolean;
	streams: Map<string, StreamState>;
	channels: ChannelMap;
};

export type ServerApi = {
	ready: Promise<void>;
	state: ServerState;
	httpServer: http.Server;
	close: () => Promise<void>;
	broadcastError: (code: string, message: string) => void;
	/** The loopback port tunnels dial, once listening. */
	tunnelPort: () => number | undefined;
};

// What the server asks of the two ways to join from anywhere. The desktop app
// supplies them, so the server never loads either network.
type P2PControl = {
	getStatus(): { host: P2PHostStatus };
	enableHost(): Promise<{ host: P2PHostStatus }>;
	disableHost(): Promise<{ host: P2PHostStatus }>;
	resetPairingCode(): Promise<{ host: P2PHostStatus }>;
	isTunnelPort(port: number | undefined): boolean;
};

type IrohControl = {
	getStatus(): IrohStatus;
	enable(network: IrohNetwork): Promise<IrohStatus>;
	disable(): Promise<IrohStatus>;
	reset(): Promise<IrohStatus>;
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
	iroh?: IrohControl;
	/** Per-launch secret gating the host control API and capture-helper endpoint. */
	controlToken: string;
	/**
	 * Extra origins allowed to open the listener WebSocket, on top of same-origin.
	 * In development the host UI is served by Vite on 5173 while the socket lives
	 * on 3456, so that origin has to be named explicitly. Empty in production.
	 */
	devOrigins?: readonly string[];
};
