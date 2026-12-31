// Minimal ambient typings for the untyped Holepunch modules used by P2PHost.
// Only the surface we call is declared; see https://docs.pears.com/building-blocks/hyperdht

declare module "hyperdht" {
	import type { Duplex } from "node:stream";

	export type KeyPair = { publicKey: Buffer; secretKey: Buffer };

	export type HyperDhtServer = {
		readonly relayAddresses: { host: string; port: number }[];
		refresh(): void;
		listen(keyPair: KeyPair): Promise<void>;
		close(): Promise<void>;
		on(event: "close", listener: () => void): void;
	};

	export type HyperDhtSocket = Duplex & {
		remotePublicKey: Buffer;
		on(event: string, listener: (...args: unknown[]) => void): HyperDhtSocket;
	};

	export default class HyperDHT {
		constructor(options?: { bootstrap?: { host: string; port: number }[] });
		static keyPair(seed?: Buffer): KeyPair;
		createServer(
			options: { reusableSocket?: boolean },
			onconnection?: (socket: HyperDhtSocket) => void,
		): HyperDhtServer;
		connect(
			remotePublicKey: Buffer,
			options?: { reusableSocket?: boolean },
		): HyperDhtSocket;
		remoteAddress(): { host: string; port: number } | null;
		destroy(options?: { force?: boolean }): Promise<void>;
	}
}

declare module "z32" {
	const z32: {
		encode(buf: Buffer | Uint8Array): string;
		decode(s: string, out?: Buffer | Uint8Array): Buffer;
	};
	export default z32;
}
