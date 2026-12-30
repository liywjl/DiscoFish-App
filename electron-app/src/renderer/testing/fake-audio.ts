import { vi } from "vitest";

export interface StartedSource {
	at: number;
	frames: number;
}

class FakeAudioParam {
	cancelScheduledValues = vi.fn();
	setValueAtTime = vi.fn();
	linearRampToValueAtTime = vi.fn();

	constructor(public value: number) {}
}

export class FakeAudioNode {
	connect = vi.fn();
	disconnect = vi.fn();
}

export class FakeGainNode extends FakeAudioNode {
	gain = new FakeAudioParam(1);
}

export class FakeAnalyserNode extends FakeAudioNode {
	fftSize = 2048;
	frequencyBinCount = 16;
	getByteFrequencyData = vi.fn();
}

export class FakeMediaStreamDestination extends FakeAudioNode {
	stream = {};
}

export class FakeAudioBuffer {
	readonly duration: number;
	private readonly channelData: Float32Array[];

	constructor(
		readonly numberOfChannels: number,
		readonly length: number,
		readonly sampleRate: number,
	) {
		this.duration = length / sampleRate;
		this.channelData = Array.from(
			{ length: numberOfChannels },
			() => new Float32Array(length),
		);
	}

	getChannelData(channel: number) {
		return this.channelData[channel];
	}
}

export class FakeBufferSource extends FakeAudioNode {
	buffer: FakeAudioBuffer | null = null;
	onended: (() => void) | null = null;
	startedAt: number | null = null;
	start = vi.fn((at: number) => {
		this.startedAt = at;
	});
	stop = vi.fn();
}

class FakeConstantSource extends FakeAudioNode {
	offset = { value: 1 };
	start = vi.fn();
	stop = vi.fn();
}

export class FakeAudioContext {
	currentTime = 10;
	state: AudioContextState = "running";
	destination = new FakeAudioNode();
	onstatechange: (() => void) | null = null;
	sources: FakeBufferSource[] = [];
	gains: FakeGainNode[] = [];
	analysers: FakeAnalyserNode[] = [];
	mediaDestinations: FakeMediaStreamDestination[] = [];
	constantSources: FakeConstantSource[] = [];
	resume = vi.fn(() => Promise.resolve());
	close = vi.fn(() => Promise.resolve());

	constructor(readonly sampleRate = 48000) {}

	createGain() {
		const gain = new FakeGainNode();
		this.gains.push(gain);
		return gain;
	}

	createAnalyser() {
		const analyser = new FakeAnalyserNode();
		this.analysers.push(analyser);
		return analyser;
	}

	createConstantSource() {
		const source = new FakeConstantSource();
		this.constantSources.push(source);
		return source;
	}

	createMediaStreamDestination() {
		const destination = new FakeMediaStreamDestination();
		this.mediaDestinations.push(destination);
		return destination;
	}

	createBuffer(channels: number, frames: number, sampleRate: number) {
		return new FakeAudioBuffer(channels, frames, sampleRate);
	}

	createBufferSource() {
		const source = new FakeBufferSource();
		this.sources.push(source);
		return source;
	}

	startedSources(): StartedSource[] {
		return this.sources.flatMap((source) => {
			if (source.startedAt === null) return [];
			return [{ at: source.startedAt, frames: source.buffer?.length ?? 0 }];
		});
	}
}

export class FakeAudioElement {
	paused = true;
	srcObject: unknown = null;
	autoplay = false;
	playsInline = false;
	play = vi.fn(() => {
		this.paused = false;
		return Promise.resolve();
	});
	pause = vi.fn(() => {
		this.paused = true;
	});
}

export function asAudioContext(fake: FakeAudioContext): AudioContext {
	return fake as unknown as AudioContext;
}

export function asAudioElement(fake: FakeAudioElement): HTMLAudioElement {
	return fake as unknown as HTMLAudioElement;
}
