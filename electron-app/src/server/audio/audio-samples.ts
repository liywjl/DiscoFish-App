export interface SampleStats {
	peak: number;
	rms: number;
	clippedSamples: number;
	invalidSamples: number;
}

export function limitSampleForPlayback(sample: number): number {
	if (!Number.isFinite(sample)) return 0;
	if (sample <= -1) return -1;
	if (sample >= 1) return 1;
	return sample;
}

export function analyzeSamples(samples: Float32Array): SampleStats {
	let peak = 0;
	let sumSquares = 0;
	let clippedSamples = 0;
	let invalidSamples = 0;

	for (let i = 0; i < samples.length; i++) {
		const sample = samples[i];
		if (!Number.isFinite(sample)) {
			invalidSamples++;
			continue;
		}

		const abs = Math.abs(sample);
		if (abs > peak) peak = abs;
		if (abs > 1) clippedSamples++;
		sumSquares += sample * sample;
	}

	return {
		peak,
		rms: samples.length > 0 ? Math.sqrt(sumSquares / samples.length) : 0,
		clippedSamples,
		invalidSamples,
	};
}

export function needsPlaybackLimiting(stats: SampleStats): boolean {
	return stats.clippedSamples > 0 || stats.invalidSamples > 0;
}

export function limitSamplesForPlayback(
	samples: Float32Array,
	stats: SampleStats,
): Float32Array {
	if (!needsPlaybackLimiting(stats)) return samples;

	const limited = new Float32Array(samples.length);
	for (let i = 0; i < samples.length; i++) {
		limited[i] = limitSampleForPlayback(samples[i]);
	}
	return limited;
}

export function float32View(payload: Buffer): Float32Array {
	const isAligned = (payload.byteOffset & 0b11) === 0;
	if (isAligned) {
		return new Float32Array(
			payload.buffer,
			payload.byteOffset,
			payload.byteLength / Float32Array.BYTES_PER_ELEMENT,
		);
	}
	const copied = new ArrayBuffer(payload.byteLength);
	new Uint8Array(copied).set(payload);
	return new Float32Array(copied);
}

export function bufferFromSamples(samples: Float32Array): Buffer {
	return Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
}
