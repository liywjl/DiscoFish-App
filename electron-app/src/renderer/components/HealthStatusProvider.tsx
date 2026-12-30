import type { ReactNode } from "react";
import {
	HealthStatusContext,
	useHealthMonitor,
} from "../hooks/useHealthStatus";

export function HealthStatusProvider({ children }: { children: ReactNode }) {
	const assessment = useHealthMonitor();
	return (
		<HealthStatusContext.Provider value={assessment}>
			{children}
		</HealthStatusContext.Provider>
	);
}
