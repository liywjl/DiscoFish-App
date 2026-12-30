import { useEffect, useState } from "react";

const WAITING_DELAY_MS = 500;

export function useDelayedBusy(busy: boolean): boolean {
	const [showWaiting, setShowWaiting] = useState(false);
	useEffect(() => {
		if (!busy) {
			setShowWaiting(false);
			return;
		}
		const timer = setTimeout(() => setShowWaiting(true), WAITING_DELAY_MS);
		return () => clearTimeout(timer);
	}, [busy]);
	return showWaiting;
}
