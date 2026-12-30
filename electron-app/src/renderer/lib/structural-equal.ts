type Structure = Record<string, unknown>;

function isStructure(value: unknown): value is Structure {
	return typeof value === "object" && value !== null;
}

export function isStructurallyEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (!isStructure(a) || !isStructure(b)) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return (
		keys.length === Object.keys(b).length &&
		keys.every(
			(key) => Object.hasOwn(b, key) && isStructurallyEqual(a[key], b[key]),
		)
	);
}

export function keepEqualItems<T>(
	previous: T[],
	next: T[],
	keyOf: (item: T) => unknown,
): T[] {
	const previousByKey = new Map(previous.map((item) => [keyOf(item), item]));
	const merged = next.map((item) => {
		const match = previousByKey.get(keyOf(item));
		return match !== undefined && isStructurallyEqual(match, item)
			? match
			: item;
	});
	const unchanged =
		merged.length === previous.length &&
		merged.every((item, index) => item === previous[index]);
	return unchanged ? previous : merged;
}
