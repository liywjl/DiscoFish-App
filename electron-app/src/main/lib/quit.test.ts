// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createQuitHandler, unlessAbandoned } from "./quit";

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("quit cleanup", () => {
	it("blocks repeated quits and resumes on a later turn after cleanup", async () => {
		let finish!: () => void;
		const close = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					finish = resolve;
				}),
		);
		const quit = vi.fn();
		const handler = createQuitHandler({
			tasks: [{ name: "automation", close }],
			quit,
			log: vi.fn(),
		});
		const event = { preventDefault: vi.fn() };
		handler(event);
		handler(event);
		await nextTurn();
		expect(event.preventDefault).toHaveBeenCalledTimes(2);
		expect(close).toHaveBeenCalledTimes(1);
		expect(quit).not.toHaveBeenCalled();
		finish();
		await Promise.resolve();
		expect(quit).not.toHaveBeenCalled();
		await nextTurn();
		expect(quit).toHaveBeenCalledTimes(1);
		const resumedEvent = { preventDefault: vi.fn() };
		handler(resumedEvent);
		expect(resumedEvent.preventDefault).not.toHaveBeenCalled();
		expect(close).toHaveBeenCalledTimes(1);
	});

	it("logs failed cleanup, closes remaining resources and resumes", async () => {
		const error = new Error("close failed");
		const log = vi.fn();
		const closeHelper = vi.fn();
		const quit = vi.fn();
		const handler = createQuitHandler({
			tasks: [
				{
					name: "automation",
					close: () => {
						throw error;
					},
				},
				{ name: "helper", close: closeHelper },
			],
			quit,
			log,
		});
		handler({ preventDefault: vi.fn() });
		await Promise.resolve();
		await nextTurn();
		expect(log).toHaveBeenCalledWith("failed to close automation", error);
		expect(closeHelper).toHaveBeenCalledTimes(1);
		expect(quit).toHaveBeenCalledTimes(1);
	});
});

describe("a page load that fails", () => {
	const failedLoad = () => Promise.reject(new Error("ERR_FAILED"));

	it("doesn't count as a failure once the window or app is going away", async () => {
		await expect(unlessAbandoned(failedLoad(), () => true)).resolves.toBe(
			undefined,
		);
	});

	it("doesn't count as a failure when a reload replaced it", async () => {
		const superseded = Promise.reject(
			Object.assign(new Error("ERR_ABORTED (-3) loading"), {
				code: "ERR_ABORTED",
			}),
		);

		await expect(unlessAbandoned(superseded, () => false)).resolves.toBe(
			undefined,
		);
	});

	it("still fails while the window is meant to be there", async () => {
		await expect(unlessAbandoned(failedLoad(), () => false)).rejects.toThrow(
			"ERR_FAILED",
		);
	});
});
