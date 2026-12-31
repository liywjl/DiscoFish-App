const featuredCreatures: Record<string, number> = {
	jelly: 1,
	sonar: 1,
	crab: 1,
	reef: 1,
	sardines: 3,
	kraken: 1,
	angler: 1,
};

export function audienceCapacity(width: number, height: number) {
	const scale = Math.min(width / 400, height / 300);
	const area = 400 * 300 * scale * scale;
	if (area >= 480_000) return 30;
	if (area >= 180_000) return 20;
	return 10;
}

export function companionCount(
	themeId: string,
	listeners: number,
	capacity: number,
) {
	const featured = featuredCreatures[themeId];
	if (!featured || !Number.isFinite(listeners)) return 0;
	return Math.max(0, Math.min(Math.floor(listeners), capacity, 30) - featured);
}

export function companionPlacement(index: number) {
	// Stable slots keep existing creatures in place when the audience changes.
	const depth = index % 3;
	return {
		x: 30 + ((index * 137) % 340),
		y: 38 + ((index * 59) % 206),
		scale: 0.13 + depth * 0.065,
		opacity: 0.25 + depth * 0.16,
		direction: index % 2 === 0 ? 1 : -1,
		angle: ((index * 17) % 45) - 22,
	};
}
