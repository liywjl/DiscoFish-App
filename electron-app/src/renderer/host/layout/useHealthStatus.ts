import { createContext, useContext, useState } from "react";
import type { PerfPayload } from "../../../shared/host-payloads";
import { hostFetch } from "../../server-api/host-api";
import { usePolling } from "../requests/usePolling";
import {
	addHealthReading,
	assessHealth,
	dropUnconfirmedReading,
	type HealthAssessment,
	NO_READINGS,
} from "./health-assessment";

const HEALTH_POLL_MS = 5000;

export const HealthStatusContext = createContext<HealthAssessment>(
	NO_READINGS.shown,
);

export function useHealthStatus(): HealthAssessment {
	return useContext(HealthStatusContext);
}

export function useHealthMonitor(): HealthAssessment {
	const [readings, setReadings] = useState(NO_READINGS);

	usePolling(
		async (signal) => {
			try {
				const res = await hostFetch("/api/host/perf", { signal });
				if (!res.ok) {
					setReadings(dropUnconfirmedReading);
					return;
				}
				const next = assessHealth((await res.json()) as PerfPayload);
				if (signal.aborted) return;
				setReadings((current) => addHealthReading(current, next));
			} catch {
				// Keep the last known assessment when the host is unavailable.
				setReadings(dropUnconfirmedReading);
			}
		},
		{ intervalMs: HEALTH_POLL_MS },
	);

	return readings.shown;
}
