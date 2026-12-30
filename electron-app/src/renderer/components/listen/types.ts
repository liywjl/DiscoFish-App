export type P2PStatus = {
	supported: boolean;
	host?: {
		enabled: boolean;
		pairingCode: string | null;
		connectedPeers?: number;
	};
};

export type HostInfo = {
	ip: string;
	apiPort: number;
	devUiPort: number;
	prodUiPort: number;
};

export type ListenTabId = "app" | "browser";
