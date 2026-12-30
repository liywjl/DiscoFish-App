export const PCM_FLOAT32_BYTES = Float32Array.BYTES_PER_ELEMENT;

export function isValidChannelCount(channels: number): boolean {
	return Number.isInteger(channels) && channels > 0;
}

export function isValidInterleavedSampleCount(
	sampleCount: number,
	channels: number,
): boolean {
	return (
		Number.isInteger(sampleCount) &&
		sampleCount > 0 &&
		isValidChannelCount(channels) &&
		sampleCount % channels === 0
	);
}

export function isValidPcmFloat32ByteLength(
	byteLength: number,
	channels: number,
): boolean {
	return (
		Number.isInteger(byteLength) &&
		byteLength > 0 &&
		byteLength % PCM_FLOAT32_BYTES === 0 &&
		isValidInterleavedSampleCount(byteLength / PCM_FLOAT32_BYTES, channels)
	);
}
