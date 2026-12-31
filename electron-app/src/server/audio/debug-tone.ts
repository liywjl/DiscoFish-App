import { CHANNELS, SAMPLE_RATE } from "./audio-config";

interface DebugTonePacketOptions {
	packetFrames: number;
	frequencyHz: number;
	gain: number;
	emittedFrames: number;
	totalFrames: number;
	fadeFrames: number;
	phase: number;
}

interface DebugTonePacket {
	samples: Float32Array;
	nextPhase: number;
}

export function generateDebugTonePacket({
	packetFrames,
	frequencyHz,
	gain,
	emittedFrames,
	totalFrames,
	fadeFrames,
	phase,
}: DebugTonePacketOptions): DebugTonePacket {
	const samples = new Float32Array(packetFrames * CHANNELS);
	const phaseStep = (2 * Math.PI * frequencyHz) / SAMPLE_RATE;
	let nextPhase = phase;

	for (let frame = 0; frame < packetFrames; frame++) {
		const absoluteFrame = emittedFrames + frame;
		const fadeIn = fadeFrames > 0 ? Math.min(1, absoluteFrame / fadeFrames) : 1;
		const framesUntilEnd = totalFrames - absoluteFrame;
		const fadeOut =
			fadeFrames > 0 ? Math.min(1, framesUntilEnd / fadeFrames) : 1;
		const envelope = Math.min(fadeIn, fadeOut);
		const sample = Math.sin(nextPhase) * gain * envelope;
		for (let channel = 0; channel < CHANNELS; channel++) {
			samples[frame * CHANNELS + channel] = sample;
		}
		nextPhase += phaseStep;
		if (nextPhase >= Math.PI * 2) nextPhase -= Math.PI * 2;
	}

	return { samples, nextPhase };
}
