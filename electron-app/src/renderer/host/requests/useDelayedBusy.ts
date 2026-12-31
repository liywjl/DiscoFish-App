import { useEffect, useState } from "react";

const WAITING_DELAY_MS = 500;

export function useDelayedBusy(
	busy: boolean,
	delayMs = WAITING_DELAY_MS,
): boolean {
	const [showWaiting, setShowWaiting] = useState(false);
	useEffect(() => {
		if (!busy) {
			setShowWaiting(false);
			return;
		}
		const timer = setTimeout(() => setShowWaiting(true), delayMs);
		return () => clearTimeout(timer);
	}, [busy, delayMs]);
	return showWaiting;
}
