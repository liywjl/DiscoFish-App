// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createParentLookup, loadAncestry, parsePpid } from "./processes";

describe("parsePpid", () => {
	it("survives spaces and parens in the comm field", () => {
		// Field 2 is comm, wrapped in parens; field 4 is ppid.
		expect(parsePpid("9596 (Web Content (x)) S 9313 9313 0 0")).toBe(9313);
	});

	it("returns null on garbage", () => {
		expect(parsePpid("nonsense")).toBeNull();
	});
});

describe("loadAncestry", () => {
	// 9596 (content) → 9313 (firefox) → 1
	const tree: Record<number, number> = { 9596: 9313, 9313: 1, 4242: 1 };
	const parentOf = async (pid: number) => tree[pid] ?? null;

	it("finds an ancestor up the chain", async () => {
		const isDescendant = await loadAncestry([9596], parentOf);
		expect(isDescendant(9596, 9313)).toBe(true);
	});

	it("treats a pid as its own descendant", async () => {
		const isDescendant = await loadAncestry([9313], parentOf);
		expect(isDescendant(9313, 9313)).toBe(true);
	});

	it("rejects an unrelated process", async () => {
		const isDescendant = await loadAncestry([4242], parentOf);
		expect(isDescendant(4242, 9313)).toBe(false);
	});

	it("gives up rather than looping forever on a cycle", async () => {
		const cyclic = async (pid: number) => (pid === 5 ? 6 : 5);
		const isDescendant = await loadAncestry([5], cyclic, 8);
		expect(isDescendant(5, 999)).toBe(false);
	});

	it("reads each shared ancestor once", async () => {
		const readParent = vi.fn(parentOf);
		await loadAncestry([9596, 9596, 9313], createParentLookup(readParent));
		expect(readParent.mock.calls.map(([pid]) => pid).sort()).toEqual([
			9313, 9596,
		]);
	});
});
