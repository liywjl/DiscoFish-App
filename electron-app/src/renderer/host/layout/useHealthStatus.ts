import { createContext, useContext, useRef, useState } from "react";
import type { PerfPayload } from "../../../shared/host-payloads";
import { hostFetch } from "../../server-api/host-api";
import { usePolling } from "../requests/usePolling";

export type HealthLevel = "ok" | "warn" | "alert" | "unknown";

export interface HealthAssessment {
	level: HealthLevel;
	label: string;
	message: string;
}

const CPU_LIMITS = { warn: 70, alert: 85 };
const ENCODE_LIMITS_MS = { warn: 10, alert: 20 };
const LAG_LIMITS_MS = { warn: 20, alert: 50 };
const RTT_LIMITS_MS = { warn: 80, alert: 180 };

type PressureLevel = "warn" | "alert";

function isComputerAt(
	level: PressureLevel,
	{ cpu, audioQuality, eventLoop }: PerfPayload,
) {
	return (
		cpu.percent >= CPU_LIMITS[level] ||
		audioQuality.averageEncodeTimeMs > ENCODE_LIMITS_MS[level] ||
		eventLoop.lagMs > LAG_LIMITS_MS[level]
	);
}

function isNetworkAt(level: PressureLevel, { users }: PerfPayload) {
	return users.clients.some(
		({ lastRttMs = 0 }) => lastRttMs >= RTT_LIMITS_MS[level],
	);
}

export function assessHealth(data: PerfPayload | null): HealthAssessment {
	if (!data) {
		return {
			level: "unknown",
			label: "Checking system",
			message: "Measuring your computer and network…",
		};
	}
	if (isComputerAt("alert", data)) {
		return {
			level: "alert",
			label: "Computer strained",
			message:
				"Your computer is struggling — audio may stutter. Try closing other apps or removing a channel.",
		};
	}
	if (isNetworkAt("alert", data)) {
		return {
			level: "alert",
			label: "Network latency high",
			message:
				"Some listeners may hear stutters. Check the host and listener connections.",
		};
	}
	if (isComputerAt("warn", data)) {
		return {
			level: "warn",
			label: "Computer busy",
			message:
				"Your computer is working harder than usual. Audio should still sound fine — heads up in case things get busier.",
		};
	}
	if (isNetworkAt("warn", data)) {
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
		message:
			data.users.clients.length > 0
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
