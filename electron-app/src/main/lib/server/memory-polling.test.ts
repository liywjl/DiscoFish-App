// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { readVmStatPages, startMemoryPolling } from "./memory-polling";

const exec = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ exec }));

const VM_STAT_OUTPUT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10.
Pages active:                            500.
Pages inactive:                           20.
Pages speculative:                         3.
Pages wired down:                        400.
Pages purgeable:                           7.
`;

afterEach(() => {
	vi.useRealTimers();
	exec.mockReset();
});

describe("readVmStatPages", () => {
	it("adds free, inactive, speculative and purgeable pages", () => {
		expect(readVmStatPages(VM_STAT_OUTPUT)).toBe(40);
	});

	it("ignores output without available page counts", () => {
		expect(readVmStatPages("Pages active: 12.\nnonsense")).toBe(0);
	});
});

describe("startMemoryPolling on macOS", () => {
	function answerCommands() {
		exec.mockImplementation(
			(command: string, callback: (error: null, stdout: string) => void) => {
				callback(null, command === "vm_stat" ? VM_STAT_OUTPUT : "16384\n");
			},
		);
	}

	it("reports available bytes using the system page size", async () => {
		answerCommands();
		const onUpdate = vi.fn();
		const stop = startMemoryPolling(onUpdate, { platform: "darwin" });
		await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledWith(40 * 16384));
		stop();
	});

	it("never starts the interval when stopped before the sampler loads", async () => {
		vi.useFakeTimers();
		answerCommands();
		const onUpdate = vi.fn();
		const stop = startMemoryPolling(onUpdate, { platform: "darwin" });
		stop();
		await vi.dynamicImportSettled();
		await Promise.resolve();
		expect(vi.getTimerCount()).toBe(0);
		expect(onUpdate).not.toHaveBeenCalled();
	});
});
