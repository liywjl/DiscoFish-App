export interface DebugTonePacketOptions {
	packetFrames: number;
	channels: number;
	sampleRate: number;
	frequencyHz: number;
	gain: number;
	emittedFrames: number;
	totalFrames: number;
	fadeFrames: number;
	phase: number;
}

export interface DebugTonePacket {
	samples: Float32Array;
	nextPhase: number;
}

export function generateDebugTonePacket({
	packetFrames,
	channels,
	sampleRate,
	frequencyHz,
	gain,
	emittedFrames,
	totalFrames,
	fadeFrames,
	phase,
}: DebugTonePacketOptions): DebugTonePacket {
	const safePacketFrames = Math.max(0, Math.floor(packetFrames));
	const safeChannels = Math.max(1, Math.floor(channels));
	const samples = new Float32Array(safePacketFrames * safeChannels);
	const phaseStep = (2 * Math.PI * frequencyHz) / sampleRate;
	let nextPhase = phase;

	for (let frame = 0; frame < safePacketFrames; frame++) {
		const absoluteFrame = emittedFrames + frame;
		const fadeIn = fadeFrames > 0 ? Math.min(1, absoluteFrame / fadeFrames) : 1;
		const framesUntilEnd = totalFrames - absoluteFrame;
		const fadeOut =
			fadeFrames > 0 ? Math.min(1, framesUntilEnd / fadeFrames) : 1;
		const envelope = Math.min(fadeIn, fadeOut);
		const sample = Math.sin(nextPhase) * gain * envelope;
		for (let ch = 0; ch < safeChannels; ch++) {
			samples[frame * safeChannels + ch] = sample;
		}
		nextPhase += phaseStep;
		if (nextPhase >= Math.PI * 2) nextPhase -= Math.PI * 2;
	}

	return { samples, nextPhase };
}
