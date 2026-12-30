import http from "node:http";
import type { Socket } from "node:net";
import path from "node:path";
import { createDiagnostics } from "@discofish/protocol";
import { WebSocketServer } from "ws";
import { createAudioPipeline } from "./server/audio-pipeline";
import { defaultAudioProcessing } from "./server/audio-processing";
import {
	type CaptureGateway,
	legacyCaptureGateway,
	permissionedCaptureGateway,
} from "./server/capture-gateway";
import { resumeChannelCaptures } from "./server/capture-resume";
import { ChannelMap, StreamChannelIndex } from "./server/channel-map";
import { createHelperConnection } from "./server/helper-connection";
import { startHostLevelFeed } from "./server/host-level-feed";
import { createHttpApp } from "./server/http-app";
import { createListenerBroadcasts } from "./server/listener-broadcasts";
import { startListenerConnections } from "./server/listener-connections";
import {
	HELPER_MAX_PAYLOAD_BYTES,
	LISTENER_MAX_FRAGMENTS,
	LISTENER_MAX_PAYLOAD_BYTES,
} from "./server/listener-guard";
import { createListenerProtocol } from "./server/listener-protocol";
import { ListenerSettings } from "./server/listener-settings";
import { configureRequestLimits } from "./server/request-limits";
import { captureRoutes } from "./server/routes/capture";
import { channelRoutes } from "./server/routes/channels";
import { listenerSettingsRoutes } from "./server/routes/listener-settings";
import { networkRoutes } from "./server/routes/network";
import { telemetryRoutes } from "./server/routes/telemetry";
import type {
	CreateAudioServerOptions,
	ServerApi,
	ServerState,
} from "./server/state-types";
import { createTransport } from "./server/transport";
import { createUpgradeRouter } from "./server/upgrade-router";

export type { ServerApi } from "./server/state-types";

const INITIAL_BYTE_TIMEOUT_MS = 15_000;

function terminateSockets(server: WebSocketServer) {
	for (const client of server.clients) client.terminate();
	server.close();
}

function logServerErrors(server: WebSocketServer, label: string) {
	server.on("error", (err) =>
		console.warn(`[server] ${label} wss error:`, err.message),
	);
}

export function createAudioServer({
	audioProcessing = defaultAudioProcessing,
	diagnostics = createDiagnostics(),
	listenHost = "0.0.0.0",
	initialByteTimeoutMs = INITIAL_BYTE_TIMEOUT_MS,
	rendererDirectory,
	port,
	onNeedHelper,
	p2p,
	iroh,
	controlToken,
	devOrigins = [],
	macosPermissions = false,
	deviceCapture = false,
	platform = process.platform,
	onHelperDisconnected,
	listenerSettingsFile,
	certificateFile,
}: CreateAudioServerOptions): ServerApi {
	const state: ServerState = {
		port,
		windowsCache: [],
		appsCache: [],
		helperConnected: false,
		streams: new Map(),
		channels: new ChannelMap(),
		timelineFrameCounters: new Map(),
	};
	const channelIndex = new StreamChannelIndex(() => state.channels);
	const settings = new ListenerSettings(listenerSettingsFile);

	// Browser/listener clients. Listeners only ever send small JSON control
	// frames, so cap the payload well below ws's 100MB default — otherwise any
	// unauthenticated LAN peer can push a huge frame straight into JSON.parse.
	const listeners = new WebSocketServer({
		noServer: true,
		// Browsers send whole messages. A peer holding one back in thousands of
		// one-byte fragments costs the host far more memory than it costs to send,
		// and only finished messages count against the message limit. Spread because
		// @types/ws doesn't declare this option yet.
		...{ maxFragments: LISTENER_MAX_FRAGMENTS },
		maxPayload: LISTENER_MAX_PAYLOAD_BYTES,
		// Listeners answer pings under the message rate limit, in
		// listener-connections. Left automatic, a peer that sends pings and never
		// reads queues pongs in memory until the host runs out.
		autoPong: false,
	});
	// Swift helper source connection
	const helpers = new WebSocketServer({
		noServer: true,
		maxPayload: HELPER_MAX_PAYLOAD_BYTES,
	});
	const hostEvents = new WebSocketServer({
		noServer: true,
		maxPayload: LISTENER_MAX_PAYLOAD_BYTES,
	});
	logServerErrors(listeners, "listener");
	logServerErrors(helpers, "helper");
	logServerErrors(hostEvents, "host events");
	const broadcasts = createListenerBroadcasts({
		listeners,
		state,
		settings,
		diagnostics,
	});

	const audio = createAudioPipeline({
		state,
		channelIndex,
		audioProcessing,
		diagnostics,
		platform,
		broadcastStreamList: broadcasts.streamList,
	});
	const { sessions, encoders, debugTones, router: audioRouter } = audio;
	const isCaptureInUse = (streamId: string) =>
		channelIndex.channelsFor(streamId).length > 0;
	const helper = createHelperConnection({
		state,
		streams: audio.streams,
		routeAudio: audioRouter.route,
		isCaptureInUse,
		broadcastError: broadcasts.error,
		diagnostics,
		deviceCapture,
		onNeedHelper,
		onHelperDisconnected,
		onHelperConnected: (link) => {
			gateway.onHelperConnected(link);
			void resumeChannelCaptures({
				channels: state.channels.values(),
				gateway,
				helper: link,
				isCaptureInUse,
				broadcastError: broadcasts.error,
			});
			announceChannelInputs();
		},
	});
	// The Linux helper records an app's row and a row for one of its streams
	// separately, so it needs to know which inputs share a channel: there, both
	// would play that stream twice.
	const announceChannelInputs = () => {
		if (platform !== "linux") return;
		helper.link.send({
			type: "channel_inputs",
			channels: Array.from(
				state.channels.values(),
				(channel) => channel.streamIds,
			),
		});
	};
	const broadcastChannelChange = () => {
		broadcasts.streamList();
		announceChannelInputs();
	};
	const gateway: CaptureGateway = macosPermissions
		? permissionedCaptureGateway(helper.link)
		: legacyCaptureGateway(helper.link);
	const protocol = createListenerProtocol({
		sessions,
		debugTones,
		findChannel: (channelId) => state.channels.get(channelId),
		findStream: (streamId) => state.streams.get(streamId),
		isOpusReady: (timelineKey) => encoders.isOpusReady(timelineKey),
		scheduleListenerCountBroadcast: broadcasts.scheduleListenerCount,
	});
	const listenerConnections = startListenerConnections({
		wss: listeners,
		sessions,
		debugTones,
		handleMessage: protocol.handle,
		greeting: broadcasts.greeting,
		scheduleListenerCountBroadcast: broadcasts.scheduleListenerCount,
		diagnostics,
	});
	helpers.on("connection", helper.accept);
	const hostLevels = startHostLevelFeed({
		subscribers: hostEvents,
		readLevels: audioRouter.readLevels,
	});

	function resourceCounts() {
		return { webSocketClients: listeners.clients.size, ...audio.resources() };
	}

	const isTunnelled = (socket: Socket) =>
		socket.localPort === transport.tunnelPort() ||
		(p2p?.isTunnelPort(socket.remotePort) ?? false);
	const { app, allowedHostNames } = createHttpApp({
		controlToken,
		isTunnelled,
		devOrigins,
		rendererDirectory:
			rendererDirectory ??
			path.join(__dirname, "..", "renderer", "main_window"),
		hostRoutes: [
			networkRoutes({ port, p2p, iroh }),
			listenerSettingsRoutes({
				settings,
				broadcastToListeners: broadcasts.sendToAll,
			}),
			telemetryRoutes({
				state,
				diagnostics,
				metrics: audio.metrics,
				sessions,
				router: audioRouter,
				resources: resourceCounts,
			}),
			captureRoutes({
				gateway,
				helper: helper.link,
				state,
				broadcastStreamList: broadcastChannelChange,
			}),
			channelRoutes({
				state,
				sessions,
				encoders,
				router: audioRouter,
				helper: helper.link,
				broadcastStreamList: broadcastChannelChange,
			}),
		],
	});

	const httpServer = http.createServer(app);
	configureRequestLimits(httpServer, app, { isTunnelled });
	const handleUpgrade = createUpgradeRouter({
		allowedHostNames,
		devOrigins,
		controlToken,
		listeners,
		helpers,
		hostEvents,
	});
	httpServer.on("upgrade", handleUpgrade);
	const transport = createTransport({
		app,
		httpServer,
		handleUpgrade,
		port,
		listenHost,
		platform,
		initialByteTimeoutMs,
		certificateFile,
		onPortInUse: () =>
			broadcasts.error(
				"port_conflict",
				`Port ${port} is already in use. Another instance may be running.`,
			),
	});

	const ready = transport.listen().then((boundPort) => {
		state.port = boundPort;
		diagnostics.record("host.ready");
	});
	// Older callers observe startup through HTTP; keep rejection observable without an unhandled promise.
	void ready.catch(() => {});

	async function shutdown() {
		diagnostics.record("host.stopping");
		helper.shutdown();
		listenerConnections.stop();
		broadcasts.cancelScheduled();
		audio.stop();
		hostLevels.stop();
		terminateSockets(listeners);
		terminateSockets(helpers);
		terminateSockets(hostEvents);
		await transport.close();
	}

	let closePromise: Promise<void> | undefined;
	return {
		ready,
		state,
		httpServer,
		sendToHelper: helper.link.send,
		broadcastError: broadcasts.error,
		tunnelPort: () => transport.tunnelPort(),
		close: () => {
			closePromise ??= shutdown();
			return closePromise;
		},
	};
}
