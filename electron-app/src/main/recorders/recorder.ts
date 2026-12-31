export const SOURCE_KINDS = ["apps", "microphones", "devices"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

type RecorderCapabilities = {
	sourceKinds: readonly SourceKind[];
	macosPermissions: boolean;
	headless: boolean;
};

export type RecorderEvents = {
	error: [message: string];
	crashed: [message: string];
	restarting: [attempt: number, delayMs: number];
};

export interface Recorder {
	readonly capabilities: RecorderCapabilities;
	start(): boolean;
	stop(): void;
	on<Event extends keyof RecorderEvents>(
		event: Event,
		listener: (...args: RecorderEvents[Event]) => void,
	): this;
}

export type RecorderOptions = {
	serverPort: number;
	controlToken: string;
	helperPath?: string;
	defaultHelperPath: () => string;
};
