// @vitest-environment node
import os from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { createAudioServer } from "../audio-server";

vi.mock("./memory-polling", () => ({
	startMemoryPolling: () => () => {},
}));

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function cpuTimes(user: number, idle: number): os.CpuInfo[] {
	return [
		{
			model: "test",
			speed: 1000,
			times: { user, idle, nice: 0, sys: 0, irq: 0 },
		},
	];
}

it("samples CPU on a fixed cadence without letting API reads reset the window", async () => {
	vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
	const cpus = vi.spyOn(os, "cpus").mockReturnValue(cpuTimes(0, 0));
	const server = createAudioServer({ port: 34631, controlToken: "perf-test" });
	await server.ready;
	const read = async () => {
		const res = await fetch("http://127.0.0.1:34631/api/host/perf", {
			headers: { "x-control-token": "perf-test" },
		});
		expect(res.status).toBe(200);
		return res.json();
	};
	try {
		cpus.mockReturnValue(cpuTimes(200, 800));
		await vi.advanceTimersByTimeAsync(1000);
		expect((await read()).cpu.percent).toBeCloseTo(20);
		cpus.mockReturnValue(cpuTimes(300, 800));
		for (let i = 0; i < 3; i++) {
			expect((await read()).cpu.percent).toBeCloseTo(20);
		}
		expect(cpus).toHaveBeenCalledTimes(2);
		cpus.mockReturnValue(cpuTimes(1100, 900));
		await vi.advanceTimersByTimeAsync(1000);
		expect((await read()).cpu.percent).toBeCloseTo(90);
		await server.close();
		await vi.advanceTimersByTimeAsync(1000);
		expect(cpus).toHaveBeenCalledTimes(3);
	} finally {
		await server.close();
	}
});
