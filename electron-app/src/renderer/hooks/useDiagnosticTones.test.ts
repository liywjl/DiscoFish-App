import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type UseDiagnosticTonesOptions,
	useDiagnosticTones,
} from "./useDiagnosticTones";

class FakeParam {
	value = 1;
	setValueAtTime = vi.fn();
	linearRampToValueAtTime = vi.fn();
	cancelScheduledValues = vi.fn();
}

class FakeNode {
	connect = vi.fn();
	disconnect = vi.fn();
}

class FakeGain extends FakeNode {
	gain = new FakeParam();
}

class FakeScheduledSource extends FakeNode {
	onended: (() => void) | null = null;
	start = vi.fn();
	stop = vi.fn();
	constructor(readonly context: FakeAudioContext) {
		super();
	}
}

class FakeOscillator extends FakeScheduledSource {
	type = "";
	frequency = new FakeParam();
}

class FakeBufferSource extends FakeScheduledSource {
	buffer: unknown = null;
}

class FakeAudioContext {
	static instances: FakeAudioContext[] = [];
	state: AudioContextState = "suspended";
	currentTime = 0;
	destination = {};
	readonly sampleRate: number;
	oscillators: FakeOscillator[] = [];
	gains: FakeGain[] = [];
	bufferSources: FakeBufferSource[] = [];
	resume = vi.fn(async () => {
		this.state = "running";
	});
	close = vi.fn(async () => {
		this.state = "closed";
	});

	constructor(options: { sampleRate: number }) {
		this.sampleRate = options.sampleRate;
		FakeAudioContext.instances.push(this);
	}

	createGain() {
		const gain = new FakeGain();
		this.gains.push(gain);
		return gain;
	}

	createOscillator() {
		const oscillator = new FakeOscillator(this);
		this.oscillators.push(oscillator);
		return oscillator;
	}

	createBuffer(channels: number, frames: number, sampleRate: number) {
		const data = Array.from(
			{ length: channels },
			() => new Float32Array(frames),
		);
		return {
			duration: frames / sampleRate,
			getChannelData: (channel: number) => data[channel],
		};
	}

	createBufferSource() {
		const source = new FakeBufferSource(this);
		this.bufferSources.push(source);
		return source;
	}
}

function createOptions(
	overrides: Partial<UseDiagnosticTonesOptions> = {},
): UseDiagnosticTonesOptions {
	return {
		sampleRate: 48000,
		channels: 2,
		outputMode: "media-stream",
		setOutputMode: vi.fn(),
		isPlaying: false,
		ensureAudio: vi.fn(),
		togglePlay: vi.fn(),
		resetAudio: vi.fn(),
		processAudioData: vi.fn(),
		setOnAudioData: vi.fn(),
		subscribeToDebugTone: vi.fn(),
		unsubscribe: vi.fn(),
		...overrides,
	};
}

async function flushOutputStartup() {
	await act(async () => {
		await Promise.resolve();
	});
}

function onlyContext() {
	expect(FakeAudioContext.instances).toHaveLength(1);
	return FakeAudioContext.instances[0];
}

beforeEach(() => {
	FakeAudioContext.instances = [];
	vi.useFakeTimers();
	vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("useDiagnosticTones", () => {
	it("routes later channel audio back to the player after a direct server tone ends", async () => {
		const setOnAudioData = vi.fn();
		const options = createOptions({ outputMode: "direct", setOnAudioData });
		const { result } = renderHook(() => useDiagnosticTones(options));

		act(() => result.current.playServerTone(440, 1000));
		await flushOutputStartup();

		const directSink = setOnAudioData.mock.lastCall?.[0];
		expect(directSink).toBeTypeOf("function");
		expect(directSink).not.toBe(options.processAudioData);
		expect(options.subscribeToDebugTone).toHaveBeenCalledWith({
			frequencyHz: 440,
			gain: 0.12,
			durationMs: 1000,
		});
		directSink?.(new Float32Array(960).buffer);
		expect(onlyContext().bufferSources[0].start).toHaveBeenCalledOnce();
		expect(result.current.activeToneLabel).toBe("Server 440Hz (direct decode)");

		act(() => vi.advanceTimersByTime(1100));

		expect(setOnAudioData).toHaveBeenLastCalledWith(options.processAudioData);
		expect(result.current.activeToneLabel).toBeNull();
		expect(result.current.remainingMs).toBe(0);
	});

	it("starts only the latest local tone when clicks overlap output startup", async () => {
		const { result } = renderHook(() => useDiagnosticTones(createOptions()));

		act(() => {
			result.current.playLocalTone(440, 1000);
			result.current.playLocalTone(880, 1000);
		});
		await flushOutputStartup();

		const [oscillator] = onlyContext().oscillators;
		expect(onlyContext().oscillators).toHaveLength(1);
		expect(oscillator.frequency.value).toBe(880);
		expect(oscillator.start).toHaveBeenCalledOnce();
		expect(result.current.activeToneLabel).toBe("Browser 880Hz");
	});

	it("does not start a local tone stopped during output startup", async () => {
		const { result } = renderHook(() => useDiagnosticTones(createOptions()));

		act(() => {
			result.current.playLocalTone(440, 1000);
			result.current.stopTone();
		});
		await flushOutputStartup();

		expect(onlyContext().oscillators).toHaveLength(0);
		expect(result.current.activeToneLabel).toBeNull();
	});

	it("does not start a direct server tone stopped during output startup", async () => {
		const options = createOptions({ outputMode: "direct" });
		const { result } = renderHook(() => useDiagnosticTones(options));

		act(() => {
			result.current.playServerTone(440, 1000);
			result.current.stopTone();
		});
		await flushOutputStartup();

		expect(options.subscribeToDebugTone).not.toHaveBeenCalled();
		expect(options.setOnAudioData).toHaveBeenLastCalledWith(
			options.processAudioData,
		);
	});

	it("keeps the shared output open when a local tone cannot fade out", async () => {
		const { result } = renderHook(() => useDiagnosticTones(createOptions()));

		act(() => result.current.playLocalTone(440, 1000));
		await flushOutputStartup();
		const context = onlyContext();
		const [oscillator] = context.oscillators;
		oscillator.stop.mockImplementation(() => {
			throw new DOMException("closing", "InvalidStateError");
		});

		act(() => result.current.stopTone());
		act(() => result.current.playLocalTone(660, 1000));
		await flushOutputStartup();

		expect(context.close).not.toHaveBeenCalled();
		expect(onlyContext().oscillators[1].start).toHaveBeenCalledOnce();
	});

	it("rebuilds the output for a new sample rate and closes it on unmount", async () => {
		const { result, rerender, unmount } = renderHook(
			({ sampleRate }) => useDiagnosticTones(createOptions({ sampleRate })),
			{ initialProps: { sampleRate: 48000 } },
		);

		act(() => result.current.playLocalTone(440, 1000));
		await flushOutputStartup();
		rerender({ sampleRate: 44100 });
		act(() => result.current.playLocalTone(440, 1000));
		await flushOutputStartup();

		const [first, second] = FakeAudioContext.instances;
		expect(first.close).toHaveBeenCalledOnce();
		expect(second.sampleRate).toBe(44100);
		expect(second.oscillators[0].start).toHaveBeenCalledOnce();

		unmount();

		expect(second.close).toHaveBeenCalledOnce();
	});

	it("disconnects a playing local tone when its output closes", async () => {
		const { result, unmount } = renderHook(() =>
			useDiagnosticTones(createOptions()),
		);

		act(() => result.current.playLocalTone(440, 1000));
		await flushOutputStartup();
		const [, toneGain] = onlyContext().gains;
		unmount();

		expect(toneGain.disconnect).toHaveBeenCalled();
	});

	it("ignores direct tone packets that are not whole float samples", async () => {
		const setOnAudioData = vi.fn();
		const options = createOptions({ outputMode: "direct", setOnAudioData });
		const { result } = renderHook(() => useDiagnosticTones(options));

		act(() => result.current.playServerTone(440, 1000));
		await flushOutputStartup();
		const directSink = setOnAudioData.mock.lastCall?.[0];

		expect(() => directSink?.(new ArrayBuffer(6))).not.toThrow();
		expect(onlyContext().bufferSources).toHaveLength(0);
	});
});
