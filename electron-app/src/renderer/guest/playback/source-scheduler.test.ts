import { describe, expect, it } from "vitest";
import { FakeAudioContext, FakeAudioNode } from "../../testing/fake-audio";
import { createSourceScheduler } from "./source-scheduler";

const STEREO = { channels: 2, sampleRate: 48000 };

function createScheduler() {
	const ctx = new FakeAudioContext();
	const destination = new FakeAudioNode();
	const scheduler = createSourceScheduler(
		ctx as unknown as BaseAudioContext,
		destination as unknown as AudioNode,
	);
	return { ctx, destination, scheduler };
}

describe("createSourceScheduler", () => {
	it("starts sources at the requested time and returns when they end", () => {
		const { ctx, destination, scheduler } = createScheduler();

		const endTime = scheduler.schedule(new Float32Array(960), STEREO, 11);

		expect(endTime).toBeCloseTo(11.01);
		expect(ctx.startedSources()).toEqual([{ at: 11, frames: 480 }]);
		expect(ctx.sources[0].connect).toHaveBeenCalledWith(destination);
		expect(scheduler.activeCount).toBe(1);
	});

	it("forgets sources once they finish playing", () => {
		const { ctx, scheduler } = createScheduler();
		scheduler.schedule(new Float32Array(960), STEREO, 11);

		ctx.sources[0].onended?.();

		expect(scheduler.activeCount).toBe(0);
	});

	it("stops and disconnects every source immediately", () => {
		const { ctx, scheduler } = createScheduler();
		scheduler.schedule(new Float32Array(960), STEREO, 11);
		scheduler.schedule(new Float32Array(960), STEREO, 11.01);

		scheduler.stopAll();

		for (const source of ctx.sources) {
			expect(source.stop).toHaveBeenCalledWith();
			expect(source.disconnect).toHaveBeenCalled();
			expect(source.onended).toBeNull();
		}
		expect(scheduler.activeCount).toBe(0);
	});

	it("stops every source at a later time", () => {
		const { ctx, scheduler } = createScheduler();
		scheduler.schedule(new Float32Array(960), STEREO, 11);

		scheduler.stopAllAt(10.08);

		expect(ctx.sources[0].stop).toHaveBeenCalledWith(10.08);
		expect(scheduler.activeCount).toBe(0);
	});

	it("keeps stopping when a source has already ended", () => {
		const { ctx, scheduler } = createScheduler();
		scheduler.schedule(new Float32Array(960), STEREO, 11);
		scheduler.schedule(new Float32Array(960), STEREO, 11.01);
		ctx.sources[0].stop.mockImplementation(() => {
			throw new DOMException("ended", "InvalidStateError");
		});

		scheduler.stopAll();

		expect(ctx.sources[1].stop).toHaveBeenCalled();
		expect(scheduler.activeCount).toBe(0);
	});
});
