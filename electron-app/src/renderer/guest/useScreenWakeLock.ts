import { useEffect } from "react";

export function useScreenWakeLock() {
	useEffect(() => {
		if (!navigator.wakeLock) return;
		let disposed = false;
		let pending = false;
		let lock: WakeLockSentinel | null = null;

		async function acquire() {
			if (disposed || pending || document.visibilityState !== "visible") return;
			if (lock && !lock.released) return;
			pending = true;
			try {
				const acquired = await navigator.wakeLock.request("screen");
				if (disposed) {
					await acquired.release();
				} else {
					lock = acquired;
				}
			} catch {
				// HTTP listeners and some WebViews cannot acquire a screen wake lock.
			} finally {
				pending = false;
			}
		}

		void acquire();
		document.addEventListener("visibilitychange", acquire);
		return () => {
			disposed = true;
			document.removeEventListener("visibilitychange", acquire);
			void lock?.release().catch(() => {});
		};
	}, []);
}
