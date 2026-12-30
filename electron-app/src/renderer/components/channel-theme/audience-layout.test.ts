import { describe, expect, it } from "vitest";
import { audienceCapacity, companionCount } from "./audience-layout";

describe("theme audience", () => {
	it("budgets creatures by artwork area, including short wide layouts", () => {
		expect(audienceCapacity(320, 240)).toBe(10);
		expect(audienceCapacity(390, 844)).toBe(10);
		expect(audienceCapacity(720, 180)).toBe(10);
		expect(audienceCapacity(600, 450)).toBe(20);
		expect(audienceCapacity(800, 600)).toBe(30);
	});

	it("keeps the featured creatures inside the total rendering budget", () => {
		for (const capacity of [10, 20, 30]) {
			expect(companionCount("jelly", 500, capacity) + 1).toBe(capacity);
			expect(companionCount("sardines", 500, capacity) + 3).toBe(capacity);
		}
		expect(companionCount("sonar", 500, 100) + 1).toBe(30);
	});

	it("adds companions as listeners arrive and removes them as they leave", () => {
		expect(
			[0, 1, 2, 8, 3, 0].map((count) => companionCount("crab", count, 10)),
		).toEqual([0, 0, 1, 7, 2, 0]);
	});

	it("leaves non-creature scenes alone and tolerates invalid audience data", () => {
		expect(companionCount("sunset", 500, 10)).toBe(0);
		for (const count of [-1, NaN, Infinity]) {
			expect(companionCount("jelly", count, 10)).toBe(0);
		}
	});
});
