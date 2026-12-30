export interface UpdateInfo {
	latestVersion: string;
	downloadUrl: string;
	releaseNotes: string | null;
}

export interface UpdateStatus {
	version: string;
	supported: boolean;
	lastUpdateCheckAt: number | null;
	update: UpdateInfo | null;
	error: string | null;
}
