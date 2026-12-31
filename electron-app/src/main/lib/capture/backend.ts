export const SOURCE_KINDS = ["windows", "microphones", "devices"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export type CaptureCapabilities = {
	sourceKinds: readonly SourceKind[];
	macosPermissions: boolean;
	headless: boolean;
};

export type CaptureBackendEvents = {
	error: [message: string];
	crashed: [message: string];
	restarting: [attempt: number, delayMs: number];
};

export interface CaptureBackend {
	readonly capabilities: CaptureCapabilities;
	readonly isRunning: boolean;
	start(): boolean;
	stop(): void;
	prepareDesktopSession(): void;
	on<Event extends keyof CaptureBackendEvents>(
		event: Event,
		listener: (...args: CaptureBackendEvents[Event]) => void,
	): this;
}

export type CaptureBackendOptions = {
	serverPort: number;
	controlToken: string;
	helperPath?: string;
	defaultHelperPath: () => string;
};
