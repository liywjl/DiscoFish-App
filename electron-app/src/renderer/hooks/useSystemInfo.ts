import { useEffect, useState } from "react";
import type { SystemActions } from "../../shared/permissions";
import { getHostBridge } from "../lib/host-api";

export type SystemInfo = Pick<
	SystemActions,
	"platform" | "packaged" | "macOSVersion"
>;

export function useSystemInfo(): SystemInfo | null {
	const [info, setInfo] = useState<SystemInfo | null>(null);
	useEffect(() => {
		let cancelled = false;
		void getHostBridge()
			?.systemInfo?.()
			.then((next) => {
				if (!cancelled) setInfo(next);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);
	return info;
}
