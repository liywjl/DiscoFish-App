export type RecordingAccess =
	| "granted"
	| "missing"
	| "unavailable"
	| "not-required";

export interface CapturePermissionStatus {
	supported: boolean;
	recording: RecordingAccess;
	error?: string;
}

export type SettingsDestination =
	| "recording"
	| "microphone"
	| "network"
	| "firewall";

export interface SystemActions {
	platform: string;
	packaged: boolean;
	macOSVersion: string;
	openSettings: (destination: SettingsDestination) => Promise<void>;
	restart: () => Promise<void>;
}
