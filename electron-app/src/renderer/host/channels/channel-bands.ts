const BAND_COUNT = 6;
const LEVEL_DECAY = [1, 0.9, 0.75, 0.6, 0.45, 0.3];

type ChannelSource = { streamId: string };

function silentBands() {
	return new Array<number>(BAND_COUNT).fill(0);
}

function hasFrequencySignal(bands: unknown): bands is number[] {
	return Array.isArray(bands) && bands.some((band) => band > 0);
}

function loudestPerBand(bandSets: number[][]) {
	const bands = silentBands();
	for (const inputBands of bandSets) {
		inputBands.slice(0, BAND_COUNT).forEach((band, index) => {
			bands[index] = Math.max(bands[index], band);
		});
	}
	return bands;
}

function bandsFromLevels(
	inputs: ChannelSource[],
	streamLevels: Record<string, number>,
) {
	const levels = inputs.map((input) => streamLevels[input.streamId] || 0);
	const maxLevel = Math.max(...levels, 0);
	return LEVEL_DECAY.map((decay) => Math.round(maxLevel * decay));
}

export function channelFrequencyBands(
	inputs: ChannelSource[],
	streamFrequencyBands: Record<string, number[]>,
	streamLevels: Record<string, number>,
): number[] {
	if (inputs.length === 0) return silentBands();
	const activeBands = inputs
		.map((input) => streamFrequencyBands[input.streamId])
		.filter(hasFrequencySignal);
	if (activeBands.length === 0) return bandsFromLevels(inputs, streamLevels);
	return loudestPerBand(activeBands);
}
