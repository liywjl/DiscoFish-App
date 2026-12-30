import { describe, expect, it } from "vitest";
import { isStructurallyEqual, keepEqualItems } from "./structural-equal";

describe("isStructurallyEqual", () => {
	it("compares nested JSON-like values by content", () => {
		expect(
			isStructurallyEqual(
				{ id: "a", inputs: [{ streamId: "s", pid: 1 }] },
				{ id: "a", inputs: [{ streamId: "s", pid: 1 }] },
			),
		).toBe(true);
		expect(isStructurallyEqual({ inputs: [1, 2] }, { inputs: [1, 2, 3] })).toBe(
			false,
		);
		expect(isStructurallyEqual({ a: 1 }, { b: 1 })).toBe(false);
		expect(isStructurallyEqual([], {})).toBe(false);
		expect(isStructurallyEqual(null, {})).toBe(false);
	});
});

describe("keepEqualItems", () => {
	const byId = (item: { id: string }) => item.id;

	it("returns the previous list when nothing changed", () => {
		const previous = [{ id: "a", n: 1 }];
		expect(keepEqualItems(previous, [{ id: "a", n: 1 }], byId)).toBe(previous);
	});

	it("reuses unchanged items and replaces changed ones", () => {
		const a = { id: "a", n: 1 };
		const b = { id: "b", n: 1 };
		const next = keepEqualItems(
			[a, b],
			[
				{ id: "a", n: 1 },
				{ id: "b", n: 2 },
			],
			byId,
		);
		expect(next[0]).toBe(a);
		expect(next[1]).toEqual({ id: "b", n: 2 });
	});

	it("returns a new list when items are removed or reordered", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		expect(keepEqualItems([a, b], [{ id: "a" }], byId)).toEqual([a]);
		const reordered = keepEqualItems([a, b], [{ id: "b" }, { id: "a" }], byId);
		expect(reordered).toEqual([b, a]);
		expect(reordered[0]).toBe(b);
	});
});
