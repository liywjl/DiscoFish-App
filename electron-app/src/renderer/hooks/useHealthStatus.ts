import { createContext, useContext, useRef, useState } from "react";
import type { PerfPayload } from "../../shared/host-payloads";
import { hostFetch } from "../lib/host-api";
import { usePolling } from "./usePolling";

export type HealthLevel = "ok" | "warn" | "alert" | "unknown";

export interface HealthAssessment {
	level: HealthLevel;
	label: string;
	message: string;
}

const CPU_WARN = 70;
const CPU_ALERT = 85;
const ENCODE_WARN_MS = 10;
const ENCODE_ALERT_MS = 20;
const LAG_WARN_MS = 20;
const LAG_ALERT_MS = 50;
const RTT_WARN_MS = 80;
const RTT_ALERT_MS = 180;

export function assessHealth(data: PerfPayload | null): HealthAssessment {
	if (!data) {
		return {
			level: "unknown",
			label: "Checking system",
			message: "Measuring your computer and network…",
		};
	}

	const cpu = data.cpu?.percent ?? 0;
	const encode = data.audioQuality?.averageEncodeTimeMs ?? 0;
	const lag = data.eventLoop?.lagMs ?? 0;
	const clients = data.users?.clients ?? [];
	const hasListeners = clients.length > 0;
	const worstRtt = hasListeners
		? Math.max(...clients.map((c) => c.lastRttMs ?? 0))
		: 0;

	const macAlert =
		cpu >= CPU_ALERT || encode > ENCODE_ALERT_MS || lag > LAG_ALERT_MS;
	const macWarn =
		cpu >= CPU_WARN || encode > ENCODE_WARN_MS || lag > LAG_WARN_MS;
	const netAlert = hasListeners && worstRtt >= RTT_ALERT_MS;
	const netWarn = hasListeners && worstRtt >= RTT_WARN_MS;

	if (macAlert) {
		return {
			level: "alert",
			label: "Computer strained",
			message:
				"Your computer is struggling — audio may stutter. Try closing other apps or removing a channel.",
		};
	}
	if (netAlert) {
		return {
			level: "alert",
			label: "Network latency high",
			message:
				"Some listeners may hear stutters. Check the host and listener connections.",
		};
	}
	if (macWarn) {
		return {
			level: "warn",
			label: "Computer busy",
			message:
				"Your computer is working harder than usual. Audio should still sound fine — heads up in case things get busier.",
		};
	}
	if (netWarn) {
		return {
			level: "warn",
			label: "Network latency elevated",
			message:
				"Some listeners have elevated latency. Check connection quality if audio starts to break up.",
		};
	}
	return {
		level: "ok",
		label: "System OK",
		message: hasListeners
			? "System performance is good — your computer is keeping up and listeners are connected cleanly."
			: "System performance is good — your computer is keeping up. Waiting for listeners to tune in.",
	};
}

export const HealthStatusContext = createContext<HealthAssessment>(
	assessHealth(null),
);

export function useHealthStatus(): HealthAssessment {
	return useContext(HealthStatusContext);
}

type HealthReadings = {
	shown: HealthAssessment;
	pending: HealthAssessment | null;
};

const NO_READINGS: HealthReadings = {
	shown: assessHealth(null),
	pending: null,
};

function isUnderPressure(assessment: HealthAssessment | null) {
	return assessment?.level === "warn" || assessment?.level === "alert";
}

function isSameAssessment(a: HealthAssessment, b: HealthAssessment) {
	return a.level === b.level && a.label === b.label && a.message === b.message;
}

// Require two successive readings before changing status, so a brief
// rendering or scheduling spike does not become a persistent warning.
function confirmHealthReading(
	{ shown, pending }: HealthReadings,
	next: HealthAssessment,
): HealthReadings {
	const initialReading = shown.level === "unknown";
	const unchanged = next.label === shown.label;
	const continuingPressure = isUnderPressure(pending) && next.level !== "ok";
	const confirmed = next.label === pending?.label || continuingPressure;
	if (!initialReading && !unchanged && !confirmed)
		return { shown, pending: next };
	return {
		shown: isSameAssessment(shown, next) ? shown : next,
		pending: null,
	};
}

export function useHealthMonitor(refreshMs = 5000): HealthAssessment {
	const [assessment, setAssessment] = useState(NO_READINGS.shown);
	const readings = useRef(NO_READINGS);

	usePolling(
		async (signal) => {
			try {
				const res = await hostFetch("/api/host/perf", { signal });
				if (!res.ok) {
					readings.current = { ...readings.current, pending: null };
					return;
				}
				const json = (await res.json()) as PerfPayload;
				if (signal.aborted) return;
				readings.current = confirmHealthReading(
					readings.current,
					assessHealth(json),
				);
				setAssessment(readings.current.shown);
			} catch {
				// Keep the last known assessment when the host is unavailable.
				readings.current = { ...readings.current, pending: null };
			}
		},
		{ intervalMs: refreshMs },
	);

	return assessment;
}
