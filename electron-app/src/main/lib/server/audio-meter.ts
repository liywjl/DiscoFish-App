import { computeFrequencyBands, FFT_SIZE } from "./audio-fft";

const ANALYSIS_INTERVAL_MS = 50;

export class AudioMeter {
	private samples = new Float32Array(FFT_SIZE);
	private writePosition = 0;
	private filled = 0;
	private level = 0;
	private updatedAt = 0;
	private bands = [0, 0, 0, 0, 0, 0];
	private analyzedAt = -Infinity;
	private dirty = false;

	constructor(
		private sampleRate: number,
		private channels: number,
	) {}

	update(samples: Float32Array, level: number, now = performance.now()) {
		this.level = level;
		this.updatedAt = now;
		for (let i = 0; i < samples.length; i += this.channels) {
			let sum = 0;
			for (let channel = 0; channel < this.channels; channel++) {
				sum += samples[i + channel];
			}
			this.samples[this.writePosition] = sum / this.channels;
			this.writePosition = (this.writePosition + 1) % FFT_SIZE;
		}
		this.filled = Math.min(
			FFT_SIZE,
			this.filled + samples.length / this.channels,
		);
		this.dirty = true;
	}

	read(now = performance.now()) {
		const age = Math.max(0, now - this.updatedAt);
		// Analyze only when the UI asks, at most once per visual frame.
		if (
			this.dirty &&
			this.filled >= FFT_SIZE &&
			age < 300 &&
			now - this.analyzedAt >= ANALYSIS_INTERVAL_MS
		) {
			this.bands = computeFrequencyBands(
				this.samples,
				this.writePosition,
				this.sampleRate,
			);
			this.analyzedAt = now;
			this.dirty = false;
		}
		const decay = age > 100 ? Math.max(0, 1 - age / 300) : 1;
		return {
			level: Math.round(this.level * decay),
			bands: this.bands.map((band) => Math.round(band * decay)),
		};
	}
}
