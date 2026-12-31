import { limitSampleForPlayback } from "../audio-samples";

export function mixSamples(sources: Float32Array[]): Float32Array {
	const size = sources[0]?.length ?? 0;
	const mixed = new Float32Array(size);
	for (const source of sources) {
		if (source.length !== size)
			throw new Error("Mix sources must have equal lengths");
		for (let i = 0; i < size; i++) mixed[i] += source[i];
	}
	const gain = getMixHeadroomGain(sources.length);
	for (let i = 0; i < size; i++)
		mixed[i] = limitSampleForPlayback(mixed[i] * gain);
	return mixed;
}

export function getMixHeadroomGain(liveSourceCount: number): number {
	if (!Number.isFinite(liveSourceCount) || liveSourceCount <= 1) return 1;
	return 1 / Math.sqrt(liveSourceCount);
}
