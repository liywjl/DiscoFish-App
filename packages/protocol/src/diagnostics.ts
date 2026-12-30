import {
	type DiagnosticEvent,
	type DiagnosticName,
	EVENT_FIELDS,
} from "./support-report.ts";

export type { DiagnosticEvent, DiagnosticName } from "./support-report.ts";

export function createDiagnostics(
	capacity = 256,
	now = () => performance.now(),
) {
	if (!Number.isInteger(capacity) || capacity < 1 || capacity > 4096) {
		throw new Error("Diagnostic capacity must be between 1 and 4096");
	}
	const started = now();
	const events: DiagnosticEvent[] = [];
	const counts: Partial<Record<DiagnosticName, number>> = {};
	const lastRecorded = new Map<DiagnosticName, number>();
	let sequence = 0;
	let evicted = 0;
	let suppressed = 0;

	return {
		record(
			name: DiagnosticName,
			input: Record<string, unknown> = {},
			intervalMs = 0,
		) {
			if (!Object.hasOwn(EVENT_FIELDS, name)) return;
			counts[name] = (counts[name] ?? 0) + 1;
			const elapsedMs = Math.max(0, now() - started);
			const previous = lastRecorded.get(name);
			if (previous !== undefined && elapsedMs - previous < intervalMs) {
				suppressed++;
				return;
			}
			lastRecorded.set(name, elapsedMs);
			const values: Record<string, number | boolean> = {};
			for (const field of EVENT_FIELDS[name]) {
				const value = input[field];
				if (
					typeof value === "boolean" ||
					(typeof value === "number" && Number.isFinite(value))
				) {
					values[field] = value;
				}
			}
			events.push({
				sequence: ++sequence,
				elapsedMs: Math.round(elapsedMs),
				name,
				values,
			});
			if (events.length > capacity) {
				events.shift();
				evicted++;
			}
		},
		snapshot() {
			return {
				schemaVersion: 1,
				elapsedMs: Math.round(Math.max(0, now() - started)),
				capacity,
				evicted,
				suppressed,
				counts: { ...counts },
				events: events.map((event) => ({
					...event,
					values: { ...event.values },
				})),
			};
		},
	};
}

export type Diagnostics = ReturnType<typeof createDiagnostics>;
