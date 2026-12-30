export const SUPPORT_ISSUE_URL =
	"https://github.com/liywjl/DiscoFish-App/issues/new?template=bug_report.yml";
export const EVENT_FIELDS = {
	"bridge.ready": ["connections"],
	"bridge.connected": ["connections"],
	"bridge.disconnected": ["connections"],
	"bridge.closed": ["connections"],
	"bridge.error": ["connections"],
	"bridge.refused": ["connections"],
	"mobile.connecting": [],
	"mobile.disconnected": [],
	"mobile.error": [],
	"mobile.camera-denied": [],
	"mobile.active": [],
	"mobile.background": [],
	"mobile.inactive": [],
	"host.ready": [],
	"host.stopping": [],
	"helper.requested": [],
	"helper.connected": [],
	"helper.disconnected": [],
	"helper.failure": [],
	"helper.restarting": ["attempt", "delayMs"],
	"capture.started": ["streams"],
	"capture.stopped": ["streams"],
	"host.error": [],
	"listener.connected": ["clients"],
	"listener.disconnected": ["clients"],
	"transport.connecting": [],
	"transport.connected": [],
	"transport.closed": ["code"],
	"transport.error": [],
	"transport.subscribed": ["opus"],
	"codec.fallback": [],
	"codec.main-thread": [],
	"audio.invalid": [],
	"audio.backpressure": ["queuedBytes", "disconnect"],
	"audio.sample": [
		"packets",
		"underruns",
		"queuedSeconds",
		"driftMs",
		"jitterMs",
		"timelineMisses",
	],
	"playback.idle": [],
	"playback.connecting": [],
	"playback.buffering": [],
	"playback.playing": [],
	"playback.recovering": [],
	"playback.paused": [],
	"playback.error": [],
	"output.play-failed": ["reason"],
	"output.context-state": ["state"],
	"output.started": [],
	"renderer.error": [],
	"renderer.rejection": [],
	"renderer.exited": [],
	"p2p.enabled": [],
	"p2p.disabled": [],
} as const;

export type DiagnosticName = keyof typeof EVENT_FIELDS;
export type DiagnosticEvent = {
	sequence: number;
	elapsedMs: number;
	name: DiagnosticName;
	values: Record<string, number | boolean>;
};

export const SUPPORT_REPORT_LIMIT = 256 * 1024;
export const SUPPORT_SYMPTOMS = [
	"no-audio",
	"stuttering",
	"connection",
	"capture",
	"crash",
	"other",
] as const;
export type SupportSymptom = (typeof SUPPORT_SYMPTOMS)[number];
export type DiagnosticSnapshot = {
	schemaVersion: number;
	capacity: number;
	elapsedMs: number;
	evicted: number;
	suppressed: number;
	counts: Partial<Record<DiagnosticName, number>>;
	events: DiagnosticEvent[];
};
export type SupportEnvironment = {
	appVersion: string;
	platform: string;
	osVersion: string;
	architecture: string;
	runtime: string;
	runtimeVersion: string;
};
export type SupportSource = {
	role: "host" | "listener" | "mobile";
	availability: "available" | "unavailable" | "not-collected";
	environment?: SupportEnvironment;
	snapshot?: DiagnosticSnapshot;
};
export type SupportReport = {
	kind: "discofish-support-report";
	schemaVersion: 1;
	reportId: string;
	createdAt: string;
	symptom: SupportSymptom;
	sources: SupportSource[];
};

function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("Invalid report object");
	return value as Record<string, unknown>;
}
function nonnegative(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
		throw new Error("Invalid diagnostic measurement");
	return value;
}
function metadata(value: unknown): string {
	return typeof value === "string" && /^[a-zA-Z0-9 ._+()-]{1,80}$/.test(value)
		? value
		: "unknown";
}
export function sanitizeEnvironment(value: unknown): SupportEnvironment {
	const input = object(value);
	return {
		appVersion: metadata(input.appVersion),
		platform: metadata(input.platform),
		osVersion: metadata(input.osVersion),
		architecture: metadata(input.architecture),
		runtime: metadata(input.runtime),
		runtimeVersion: metadata(input.runtimeVersion),
	};
}
function isMeasurement(value: unknown): value is number | boolean {
	return (
		typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value))
	);
}
function isDiagnosticName(value: unknown): value is DiagnosticName {
	return typeof value === "string" && Object.hasOwn(EVENT_FIELDS, value);
}
function sanitizeEvent(raw: unknown): DiagnosticEvent | null {
	const event = object(raw);
	if (!isDiagnosticName(event.name)) return null;
	const fields = object(event.values);
	const values: Record<string, number | boolean> = {};
	for (const field of EVENT_FIELDS[event.name]) {
		const value = fields[field];
		if (isMeasurement(value)) values[field] = value;
	}
	return {
		sequence: nonnegative(event.sequence),
		elapsedMs: nonnegative(event.elapsedMs),
		name: event.name,
		values,
	};
}
export function sanitizeSnapshot(value: unknown): DiagnosticSnapshot {
	const input = object(value);
	if (
		input.schemaVersion !== 1 ||
		!Array.isArray(input.events) ||
		input.events.length > 4096
	)
		throw new Error("Unsupported diagnostic snapshot");
	const events = input.events
		.slice(-256)
		.map(sanitizeEvent)
		.filter((event) => event !== null);
	const rawCounts = object(input.counts);
	const counts: DiagnosticSnapshot["counts"] = {};
	for (const name of Object.keys(EVENT_FIELDS) as DiagnosticName[]) {
		if (Object.hasOwn(rawCounts, name))
			counts[name] = nonnegative(rawCounts[name]);
	}
	return {
		schemaVersion: 1,
		capacity: Math.min(256, nonnegative(input.capacity)),
		elapsedMs: nonnegative(input.elapsedMs),
		evicted:
			nonnegative(input.evicted) + Math.max(0, input.events.length - 256),
		suppressed: nonnegative(input.suppressed),
		counts,
		events,
	};
}
export function sanitizeSource(value: unknown): SupportSource {
	const input = object(value);
	if (
		typeof input.role !== "string" ||
		!["host", "listener", "mobile"].includes(input.role) ||
		typeof input.availability !== "string" ||
		!["available", "unavailable", "not-collected"].includes(input.availability)
	)
		throw new Error("Invalid report source");
	const source: SupportSource = {
		role: input.role as SupportSource["role"],
		availability: input.availability as SupportSource["availability"],
	};
	if (input.environment)
		source.environment = sanitizeEnvironment(input.environment);
	if (source.availability === "available")
		source.snapshot = sanitizeSnapshot(input.snapshot);
	return source;
}
export function createSupportReport(
	sources: SupportSource[],
	symptom: SupportSymptom = "other",
): SupportReport {
	return normalizeSupportReport({
		kind: "discofish-support-report",
		schemaVersion: 1,
		reportId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
		createdAt: new Date().toISOString(),
		symptom,
		sources,
	});
}
export function normalizeSupportReport(value: unknown): SupportReport {
	const input = object(value);
	if (input.kind !== "discofish-support-report" || input.schemaVersion !== 1)
		throw new Error("Unsupported support report");
	if (
		typeof input.reportId !== "string" ||
		!/^[a-z0-9-]{1,64}$/.test(input.reportId)
	)
		throw new Error("Invalid report identifier");
	if (
		typeof input.createdAt !== "string" ||
		!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(input.createdAt) ||
		!Number.isFinite(Date.parse(input.createdAt))
	)
		throw new Error("Invalid report date");
	if (!SUPPORT_SYMPTOMS.includes(input.symptom as SupportSymptom))
		throw new Error("Invalid report symptom");
	if (
		!Array.isArray(input.sources) ||
		input.sources.length < 1 ||
		input.sources.length > 3
	)
		throw new Error("Invalid report sources");
	const sources = input.sources.map(sanitizeSource);
	if (new Set(sources.map((source) => source.role)).size !== sources.length)
		throw new Error("Duplicate report source");
	return {
		kind: "discofish-support-report",
		schemaVersion: 1,
		reportId: input.reportId,
		createdAt: input.createdAt,
		symptom: input.symptom as SupportSymptom,
		sources,
	};
}
export function parseSupportReport(text: string): SupportReport {
	if (text.length > SUPPORT_REPORT_LIMIT)
		throw new Error("Report exceeds 256 KiB");
	return normalizeSupportReport(JSON.parse(text));
}
export function serializeSupportReport(report: SupportReport): string {
	const text = JSON.stringify(normalizeSupportReport(report), null, 2);
	if (text.length > SUPPORT_REPORT_LIMIT)
		throw new Error("Report exceeds 256 KiB");
	return text;
}
