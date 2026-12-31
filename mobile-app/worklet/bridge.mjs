// Inject transport dependencies to exercise the phone bridge on a private local DHT.
import HyperDHT from "hyperdht";
import z32 from "z32";

const PAIRING_CODE_BYTES = 32;
export const MAX_BRIDGE_CONNECTIONS = 64;
const MAX_UNREAD_BYTES = 16 * 1024 * 1024;
// A host makes one randomised holepunch per 20s, which a phone on a carrier NAT
// needs, and refuses others meanwhile. The page waits rather than failing.
const TRY_LATER_RETRY_MS = 2000;
const TRY_LATER_WINDOW_MS = 60_000;

function isAskedToTryLater(error) {
	return error?.code === "HOLEPUNCH_ABORTED";
}

// Pausing a DHT stream doesn't stop it acknowledging data, so backpressure never
// reaches the host, and a page that stops reading would let a hostile host fill
// the phone's memory. An honest stalled page is closed long before this, at about
// 1.5Mbit/s, by the host's pong timeout.
function forwardWithUnreadLimit(remote, local, teardown) {
	let unreadBytes = 0;
	remote.on("data", (chunk) => {
		unreadBytes += chunk.length;
		if (unreadBytes > MAX_UNREAD_BYTES) {
			teardown();
			return;
		}
		local.write(chunk, () => {
			unreadBytes -= chunk.length;
		});
	});
	remote.on("end", () => local.end());
}

// HyperDHT's retry over a reused path on its main socket throws past its own
// error handling when the host doesn't answer, which ends the bridge. Only a host
// with a public address is reached on that socket, and it needs no holepunch.
function forgetPathOnMainSocket(dht, publicKey) {
	const route = dht._socketPool?.routes.get(publicKey);
	if (route && route.socket === dht.socket) route.gc();
}

export function decodePairingCode(code) {
	let decoded;
	try {
		decoded = z32.decode(code.trim());
	} catch {
		throw new Error("Invalid pairing code");
	}
	if (decoded.length !== PAIRING_CODE_BYTES)
		throw new Error("Invalid pairing code");
	return decoded;
}

export async function startBridge(
	code,
	{ net, createDht = () => new HyperDHT(), onDiagnostic = () => {} },
) {
	const publicKey = decodePairingCode(code);
	const dht = createDht();
	const connections = new Set();
	let tunnelOpened = false;
	let hostReusesPath = false;
	const report = (name) => {
		// Diagnostics must never interrupt socket cleanup or audio delivery.
		try {
			onDiagnostic(name, { connections: connections.size });
		} catch {}
	};
	const server = net.createServer((local) => {
		if (connections.size >= MAX_BRIDGE_CONNECTIONS) {
			local.destroy();
			report("bridge.refused");
			return;
		}
		const connection = { local, remote: null };
		connections.add(connection);
		report("bridge.connected");
		const teardown = () => {
			if (!connections.delete(connection)) return;
			local.destroy();
			connection.remote?.destroy();
			report("bridge.disconnected");
		};
		const onError = () => {
			report("bridge.error");
			teardown();
		};
		local.on("error", onError);
		local.on("close", teardown);
		const giveUpAt = Date.now() + TRY_LATER_WINDOW_MS;
		const dial = () => {
			let remote;
			forgetPathOnMainSocket(dht, publicKey);
			try {
				// Behind a carrier NAT every tunnel needs a holepunch, and HyperDHT
				// allows one of those per 20s, so later page requests reuse this path.
				remote = dht.connect(publicKey, { reusableSocket: true });
			} catch {
				onError();
				return;
			}
			connection.remote = remote;
			let opened = false;
			remote.once("open", () => {
				opened = true;
				tunnelOpened = true;
				if (dht._socketPool?.routes.get(publicKey)) hostReusesPath = true;
				// Ending back at once closes the tunnel cleanly; the WebView may hold its
				// socket for a while, and a host that gives up and resets the tunnel makes
				// HyperDHT forget the path.
				remote.once("end", () => remote.end());
				local.pipe(remote);
				forwardWithUnreadLimit(remote, local, teardown);
			});
			remote.on("error", (error) => {
				// A host that won't reuse the path needs a punch for every request,
				// so waiting would queue each one 20s behind the last.
				const mayWaitForTurn =
					!opened &&
					isAskedToTryLater(error) &&
					(!tunnelOpened || hostReusesPath) &&
					Date.now() < giveUpAt;
				if (!mayWaitForTurn) {
					onError();
					return;
				}
				connection.remote = null;
				setTimeout(() => {
					if (connections.has(connection)) dial();
				}, TRY_LATER_RETRY_MS);
			});
			remote.on("close", () => {
				if (connection.remote === remote) teardown();
			});
		};
		dial();
	});
	server.on("error", () => report("bridge.error"));

	let port;
	try {
		port = await new Promise((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", () => {
				server.removeListener("error", reject);
				resolve(server.address().port);
			});
		});
	} catch (error) {
		await dht.destroy({ force: true }).catch(() => {});
		throw error;
	}
	report("bridge.ready");

	let closing;
	return {
		port,
		close() {
			if (closing) return closing;
			closing = (async () => {
				const closed = new Promise((resolve) => server.close(resolve));
				for (const { local, remote } of connections) {
					local.destroy();
					remote?.destroy();
				}
				await dht.destroy({ force: true });
				await closed;
				report("bridge.closed");
			})();
			return closing;
		},
	};
}
