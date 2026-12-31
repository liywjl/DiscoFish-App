import type {
	AudioLevels,
	AudioLevelsMessage,
} from "../../../shared/host-events";

export const SILENT_AUDIO_LEVELS: AudioLevels = Object.freeze({
	streamLevels: {},
	streamFrequencyBands: {},
});

function isJsonObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAudioLevelsMessage(value: unknown): value is AudioLevelsMessage {
	return (
		isJsonObject(value) &&
		value.type === "audio_levels" &&
		isJsonObject(value.streamLevels) &&
		isJsonObject(value.streamFrequencyBands)
	);
}

export function parseAudioLevelsMessage(data: string): AudioLevels | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(data);
	} catch {
		return null;
	}
	if (!isAudioLevelsMessage(parsed)) return null;
	const { streamLevels, streamFrequencyBands } = parsed;
	return { streamLevels, streamFrequencyBands };
}
