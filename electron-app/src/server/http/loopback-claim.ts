import type net from "node:net";

const WILDCARD_HOSTS = new Set(["0.0.0.0", "::"]);
const PLATFORMS_ALLOWING_LOOPBACK_OVERLAP = new Set<NodeJS.Platform>([
	"darwin",
]);

export function needsLoopbackClaim(
	listenHost: string,
	platform: NodeJS.Platform,
): boolean {
	return (
		PLATFORMS_ALLOWING_LOOPBACK_OVERLAP.has(platform) &&
		WILDCARD_HOSTS.has(listenHost)
	);
}

export function listenOn(
	server: net.Server,
	port: number,
	host: string,
): Promise<void> {
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, () => {
			server.removeListener("error", reject);
			resolve();
		});
	});
}
