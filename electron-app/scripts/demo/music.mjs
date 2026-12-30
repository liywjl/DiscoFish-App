export const SAMPLE_RATE = 48_000;

const LOOP_STEPS = 32;
const STEPS_PER_BEAT = 4;
const HIT_FRAMES = SAMPLE_RATE / 2;
const LEAD_OCTAVES = 3;

const wave = (cycles) => Math.sin(2 * Math.PI * cycles);
const noise = () => Math.random() * 2 - 1;
const fade = (seconds, speed) => Math.exp(-seconds * speed);

function kick(seconds) {
	const fallingPitch = 45 * seconds + 4 * (1 - fade(seconds, 30));
	return wave(fallingPitch) * fade(seconds, 9);
}

function snare(seconds) {
	return noise() * fade(seconds, 22);
}

function hat(seconds) {
	return noise() * fade(seconds, 70);
}

function pluck(frequency) {
	return (seconds) => {
		const cycles = frequency * seconds;
		const tone =
			wave(cycles) + 0.5 * wave(2 * cycles) + 0.25 * wave(3 * cycles);
		return tone * fade(seconds, 7);
	};
}

function hitsIn(pattern) {
	return Array.from({ length: LOOP_STEPS }, (_, step) => ({
		step,
		mark: pattern[step % pattern.length],
	})).filter(({ mark }) => mark !== ".");
}

function noteFrequency(rootFrequency, mark) {
	const semitones = Number.parseInt(mark, 36);
	return rootFrequency * 2 ** (semitones / 12);
}

function addHit(loop, firstFrame, voice, volume) {
	for (let frame = 0; frame < HIT_FRAMES; frame++) {
		loop[(firstFrame + frame) % loop.length] +=
			volume * voice(frame / SAMPLE_RATE);
	}
}

export function renderLoop(track) {
	const framesPerStep =
		(SAMPLE_RATE * 60) / track.beatsPerMinute / STEPS_PER_BEAT;
	const loop = new Float32Array(Math.round(framesPerStep * LOOP_STEPS));

	function play(pattern, volume, voiceFor) {
		for (const { step, mark } of hitsIn(pattern)) {
			const firstFrame = Math.round(step * framesPerStep);
			addHit(loop, firstFrame, voiceFor(mark), volume);
		}
	}

	const bassNote = (mark) => pluck(noteFrequency(track.rootFrequency, mark));
	const leadNote = (mark) =>
		pluck(noteFrequency(track.rootFrequency * 2 ** LEAD_OCTAVES, mark));

	play(track.kick, 0.4, () => kick);
	play(track.snare, 0.12, () => snare);
	play(track.hat, 0.05, () => hat);
	play(track.bass, 0.18, bassNote);
	play(track.lead, 0.07, leadNote);
	return loop;
}
