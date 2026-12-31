import type http from "node:http";
import net from "node:net";
import { LOOPBACK_HOST } from "../../shared/loopback";
import { createTlsRescue, type UpgradeHandler } from "./https-rescue";
import { listenOn, needsLoopbackClaim } from "./loopback-claim";

const TLS_HANDSHAKE_RECORD = 0x16;

type TransportDeps = {
	app: http.RequestListener;
	httpServer: http.Server;
	handleUpgrade: UpgradeHandler;
	port: number;
	listenHost: string;
	platform: NodeJS.Platform;
	initialByteTimeoutMs: number;
	certificateFile?: string;
	onPortInUse(): void;
};

export type Transport = {
	listen(): Promise<number>;
	close(): Promise<void>;
	/** The loopback port tunnels dial, once listening. */
	tunnelPort(): number | undefined;
};

// Phones and desktops often auto-upgrade links to https://, which a
// plain HTTP listener can only answer with a protocol error — and some
// browsers cache the upgrade per host, so redirecting back down would
// loop. Instead of letting httpServer listen directly, a raw TCP server
// sniffs the first byte of each connection: TLS handshakes (0x16) go to
// a rescue HTTPS server that serves the SAME app (and WebSocket
// upgrades) over a throwaway self-signed cert; everything else flows to
// the regular HTTP server untouched.
export function createTransport({
	app,
	httpServer,
	handleUpgrade,
	port,
	listenHost,
	platform,
	initialByteTimeoutMs,
	certificateFile,
	onPortInUse,
}: TransportDeps): Transport {
	const tlsRescue = createTlsRescue(
		app,
		handleUpgrade,
		console,
		certificateFile,
	);
	const connections = new Set<net.Socket>();

	function dispatchByFirstByte(socket: net.Socket) {
		const firstByte = socket.read(1) as Buffer | null;
		if (firstByte === null) {
			socket.destroy();
			return;
		}
		socket.unshift(firstByte);
		if (firstByte[0] === TLS_HANDSHAKE_RECORD) {
			tlsRescue.handleConnection(socket);
		} else {
			httpServer.emit("connection", socket);
		}
	}

	function routeConnection(socket: net.Socket) {
		connections.add(socket);
		socket.once("close", () => connections.delete(socket));
		socket.on("error", () => socket.destroy());
		const closeSilentSocket = () => socket.destroy();
		socket.setTimeout(initialByteTimeoutMs, closeSilentSocket);
		socket.once("readable", () => {
			socket.setTimeout(0);
			socket.off("timeout", closeSilentSocket);
			dispatchByFirstByte(socket);
		});
	}

	const netServer = net.createServer(routeConnection);
	const loopbackServer = needsLoopbackClaim(listenHost, platform)
		? net.createServer(routeConnection)
		: null;
	// Tunnels reach the server over loopback like the host's window, so they get a
	// port of their own to be told apart by before their first request.
	const tunnelServer = net.createServer(routeConnection);

	const handleListenError = (err: NodeJS.ErrnoException) => {
		if (err.code !== "EADDRINUSE") return;
		console.error(`[server] Port ${port} is already in use`);
		onPortInUse();
	};
	httpServer.on("error", handleListenError);
	netServer.on("error", handleListenError);
	loopbackServer?.on("error", handleListenError);

	return {
		async listen() {
			await listenOn(netServer, port, listenHost);
			const boundPort = (netServer.address() as net.AddressInfo).port;
			if (loopbackServer)
				await listenOn(loopbackServer, boundPort, LOOPBACK_HOST);
			await listenOn(tunnelServer, 0, LOOPBACK_HOST);
			// httpServer only receives sockets handed to it, but Node starts enforcing
			// its header and request timeouts on "listening". Without this, a client
			// can hold a socket open indefinitely by sending one byte.
			httpServer.emit("listening");
			return boundPort;
		},
		close() {
			for (const connection of connections) connection.destroy();
			tlsRescue.close();
			httpServer.close();
			loopbackServer?.close();
			tunnelServer.close();
			return new Promise((resolve) => netServer.close(() => resolve()));
		},
		tunnelPort() {
			const address = tunnelServer.address();
			return typeof address === "object" ? address?.port : undefined;
		},
	};
}
