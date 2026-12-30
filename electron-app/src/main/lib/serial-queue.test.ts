// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createSerialQueue } from "./serial-queue";

describe("createSerialQueue", () => {
	it("runs operations one at a time in submission order", async () => {
		const enqueue = createSerialQueue();
		const events: string[] = [];
		let finishFirst!: () => void;
		const first = enqueue(async () => {
			events.push("first started");
			await new Promise<void>((resolve) => {
				finishFirst = resolve;
			});
			events.push("first finished");
		});
		const second = enqueue(async () => {
			events.push("second started");
		});
		await Promise.resolve();
		expect(events).toEqual(["first started"]);
		finishFirst();
		await Promise.all([first, second]);
		expect(events).toEqual([
			"first started",
			"first finished",
			"second started",
		]);
	});

	it("keeps going after a failed operation", async () => {
		const enqueue = createSerialQueue();
		const failed = enqueue(async () => {
			throw new Error("boom");
		});
		const next = enqueue(async () => "next");
		await expect(failed).rejects.toThrow("boom");
		await expect(next).resolves.toBe("next");
	});
});
