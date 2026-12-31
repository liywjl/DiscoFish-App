import { useEffect, useRef } from "react";

export function useAnimationFrame(onFrame: () => void, enabled = true) {
	const latest = useRef(onFrame);

	useEffect(() => {
		latest.current = onFrame;
	});

	useEffect(() => {
		if (!enabled) return;
		let frameId = 0;
		const tick = () => {
			latest.current();
			frameId = requestAnimationFrame(tick);
		};
		frameId = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frameId);
	}, [enabled]);
}
