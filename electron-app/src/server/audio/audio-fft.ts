export const FFT_SIZE = 1024;
const FFT_HALF = FFT_SIZE / 2;

const HANNING = new Float64Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
	HANNING[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
}

function fft(re: Float64Array, im: Float64Array): void {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			[re[i], re[j]] = [re[j], re[i]];
			[im[i], im[j]] = [im[j], im[i]];
		}
	}
	for (let len = 2; len <= n; len *= 2) {
		const ang = (-2 * Math.PI) / len;
		const wR = Math.cos(ang);
		const wI = Math.sin(ang);
		for (let i = 0; i < n; i += len) {
			let cR = 1,
				cI = 0;
			for (let j = 0; j < len / 2; j++) {
				const uR = re[i + j];
				const uI = im[i + j];
				const k = i + j + len / 2;
				const vR = re[k] * cR - im[k] * cI;
				const vI = re[k] * cI + im[k] * cR;
				re[i + j] = uR + vR;
				im[i + j] = uI + vI;
				re[k] = uR - vR;
				im[k] = uI - vI;
				const t = cR * wR - cI * wI;
				cI = cR * wI + cI * wR;
				cR = t;
			}
		}
	}
}

const BAND_RANGES: [number, number][] = [
	[20, 150],
	[150, 400],
	[400, 1000],
	[1000, 3000],
	[3000, 8000],
	[8000, 20000],
];
const BAND_GAINS = [1.0, 1.1, 1.3, 1.6, 2.2, 3.2];

const realParts = new Float64Array(FFT_SIZE);
const imaginaryParts = new Float64Array(FFT_SIZE);

export function computeFrequencyBands(
	ringBuf: Float32Array,
	writePos: number,
	sampleRate: number,
): number[] {
	const re = realParts;
	const im = imaginaryParts.fill(0);

	for (let i = 0; i < FFT_SIZE; i++) {
		const idx = (writePos - FFT_SIZE + i + ringBuf.length) % ringBuf.length;
		re[i] = ringBuf[idx] * HANNING[i];
	}

	fft(re, im);

	const binHz = sampleRate / FFT_SIZE;

	return BAND_RANGES.map(([lo, hi], bi) => {
		const s = Math.max(1, Math.floor(lo / binHz));
		const e = Math.min(FFT_HALF - 1, Math.ceil(hi / binHz));
		let sum = 0;
		for (let i = s; i <= e; i++) {
			sum += Math.sqrt(re[i] * re[i] + im[i] * im[i]);
		}
		const avg = sum / (e - s + 1);
		const norm = (avg / FFT_HALF) * BAND_GAINS[bi];
		return Math.min(255, Math.max(0, Math.round(Math.sqrt(norm) * 900)));
	});
}
