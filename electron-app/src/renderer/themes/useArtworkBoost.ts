import { useCallback, useEffect, useRef } from "react";

const boostDuration = 2200;
const maxSpeed = 3;

export function useArtworkBoost(enabled: boolean, themeId: string) {
	const artwork = useRef<HTMLButtonElement>(null);
	const frame = useRef<number | null>(null);
	const speed = useRef(1);
	const animations = useRef<Animation[]>([]);

	const reset = useCallback(() => {
		if (frame.current !== null) cancelAnimationFrame(frame.current);
		frame.current = null;
		speed.current = 1;
		for (const animation of animations.current) animation.updatePlaybackRate(1);
		animations.current = [];
	}, []);

	const boostableTheme = enabled ? themeId : null;
	useEffect(() => {
		if (boostableTheme === null) return;
		return reset;
	}, [boostableTheme, reset]);

	function boost() {
		if (!enabled || !artwork.current) return;
		if (frame.current !== null) cancelAnimationFrame(frame.current);
		animations.current = artwork.current
			.getAnimations({ subtree: true })
			.filter((animation) => animation.playState === "running");
		if (animations.current.length === 0) return;

		const peakSpeed = Math.min(speed.current + 1.5, maxSpeed);
		const startedAt = performance.now();
		function tick(now: number) {
			const elapsed = Math.max(0, now - startedAt);
			const progress = Math.min(elapsed / boostDuration, 1);
			speed.current = 1 + (peakSpeed - 1) * (1 - progress) ** 2;
			for (const animation of animations.current) {
				animation.updatePlaybackRate(speed.current);
			}
			if (progress < 1) frame.current = requestAnimationFrame(tick);
			else frame.current = null;
		}
		tick(startedAt);
	}

	return { artwork, boost };
}
