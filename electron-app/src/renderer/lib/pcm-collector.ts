export interface PcmCollector {
	readonly sampleCount: number;
	append(samples: Float32Array): void;
	drain(): Float32Array;
	clear(): void;
}

function concatenate(parts: Float32Array[], sampleCount: number): Float32Array {
	if (parts.length === 1) return parts[0];
	const merged = new Float32Array(sampleCount);
	let offset = 0;
	for (const part of parts) {
		merged.set(part, offset);
		offset += part.length;
	}
	return merged;
}

export function createPcmCollector(): PcmCollector {
	let parts: Float32Array[] = [];
	let sampleCount = 0;

	function clear() {
		parts = [];
		sampleCount = 0;
	}

	return {
		get sampleCount() {
			return sampleCount;
		},
		append(samples) {
			parts.push(samples);
			sampleCount += samples.length;
		},
		drain() {
			const merged = concatenate(parts, sampleCount);
			clear();
			return merged;
		},
		clear,
	};
}
