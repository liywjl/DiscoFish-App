// @vitest-environment node
import { describe, expect, it } from "vitest";
import { waitUntil } from "./wait-until";

describe("waitUntil", () => {
	it("resolves once the condition holds", async () => {
		let checks = 0;
		await waitUntil(() => ++checks >= 3, 1_000, "never");
		expect(checks).toBe(3);
	});

	it("fails with the given message after the timeout", async () => {
		await expect(waitUntil(() => false, 150, "Too slow.")).rejects.toThrow(
			"Too slow.",
		);
	});

	it("propagates errors thrown by the condition", async () => {
		const failing = () => {
			throw new Error("Helper failed.");
		};
		await expect(waitUntil(failing, 1_000, "never")).rejects.toThrow(
			"Helper failed.",
		);
	});

	it("stops waiting when aborted", async () => {
		const controller = new AbortController();
		const waiting = waitUntil(() => false, 5_000, "never", controller.signal);
		controller.abort();
		await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
	});
});
