export type IrohNetwork = "direct" | "internet";

export type IrohStatus = {
	available: boolean;
	enabled: boolean;
	network: IrohNetwork;
	ticket: string | null;
	endpointId: string | null;
	connectedPeers: number;
	directPeers: number;
	relayedPeers: number;
	error: string | null;
};
