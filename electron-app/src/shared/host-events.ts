export const HOST_EVENTS_SOCKET_PATH = "/api/host/events-ws";

export type AudioLevels = {
	streamLevels: Record<string, number>;
	streamFrequencyBands: Record<string, number[]>;
};

export type AudioLevelsMessage = AudioLevels & { type: "audio_levels" };

export function audioLevelsMessage(levels: AudioLevels): string {
	const message: AudioLevelsMessage = { type: "audio_levels", ...levels };
	return JSON.stringify(message);
}
