import { describe, expect, it } from "vitest";
import { createRecoveryTracker } from "./recovery-tracker";

describe("createRecoveryTracker", () => {
	it("asks for recovery on the third failure within the window", () => {
		const recovery = createRecoveryTracker();

		expect(recovery.recordFailure(1000)).toBe(false);
		expect(recovery.recordFailure(2000)).toBe(false);
		expect(recovery.recordFailure(3000)).toBe(true);
		expect(recovery.recordFailure(3100)).toBe(false);
	});

	it("forgets failures older than the window", () => {
		const recovery = createRecoveryTracker();
		recovery.recordFailure(0);
		recovery.recordFailure(1000);

		expect(recovery.recordFailure(9500)).toBe(false);
	});

	it("doesn't ask for another recovery during the cooldown", () => {
		const recovery = createRecoveryTracker();
		recovery.markRecovered(1000);
		recovery.recordFailure(1100);
		recovery.recordFailure(1200);

		expect(recovery.recordFailure(1300)).toBe(false);
		expect(recovery.recordFailure(4000)).toBe(true);
	});

	it("holds off resyncs during the cooldown after a recovery", () => {
		const recovery = createRecoveryTracker();
		recovery.markRecovered(1000);

		expect(recovery.isResyncAllowed(3999)).toBe(false);
		expect(recovery.isResyncAllowed(4000)).toBe(true);

		recovery.clear();
		expect(recovery.isResyncAllowed(1001)).toBe(true);
	});
});
