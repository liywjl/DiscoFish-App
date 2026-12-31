import { isHeldByDhtNodes, type P2PDht, type P2PDhtServer } from "./hyperdht";

// HyperDHT's own announce loop retries every 5 minutes, and nothing wakes it when
// the route to the DHT comes back without an interface change.
const ANNOUNCE_RETRY_MS = 10_000;
// DHT nodes forward dials to the address they saw the host announce from, and
// HyperDHT only announces again every 5 minutes, or when this machine's own
// network changes. A NAT given a new public address by the ISP, or a carrier NAT
// re-mapping the host, changes nothing on the machine.
const PUBLIC_ADDRESS_CHECK_MS = 10_000;

type Sighting = { relay: string; seenAt: string };

async function askRelayForAddress(
	server: P2PDhtServer,
	dht: P2PDht,
): Promise<Sighting | null> {
	const relay = server.relayAddresses.at(-1);
	if (!relay) return null;
	const reply = await dht.ping(relay).catch(() => null);
	if (!reply) return null;
	return {
		relay: `${relay.host}:${relay.port}`,
		seenAt: `${reply.to.host}:${reply.to.port}`,
	};
}

/** Announces again whenever phones could no longer find the host. */
export function keepAnnounced(server: P2PDhtServer, dht: P2PDht): () => void {
	let isStopped = false;
	let last: Sighting | null = null;

	function announceUnlessHeld() {
		if (!isHeldByDhtNodes(server, dht)) server.refresh();
	}

	async function announceIfAddressMoved() {
		const current = await askRelayForAddress(server, dht);
		if (!current || isStopped) return;
		const hasMoved =
			last?.relay === current.relay && last.seenAt !== current.seenAt;
		if (hasMoved) server.refresh();
		last = current;
	}

	const retry = setInterval(announceUnlessHeld, ANNOUNCE_RETRY_MS);
	const addressCheck = setInterval(
		() => void announceIfAddressMoved(),
		PUBLIC_ADDRESS_CHECK_MS,
	);
	retry.unref();
	addressCheck.unref();

	return () => {
		isStopped = true;
		clearInterval(retry);
		clearInterval(addressCheck);
	};
}
