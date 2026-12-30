import { readFileSync } from "node:fs";
import { escapeHtml } from "./report.mjs";

const h = escapeHtml;
const signalDescriptions = {
	"output.play-failed":
		"The audio element rejected playback. This can explain silence even when audio buffers were scheduled.",
	"helper.failure": "The native capture helper reported a failure.",
	"renderer.error":
		"The listener recorded an unhandled error. Raw error text is intentionally excluded.",
	"renderer.rejection": "The listener recorded an unhandled promise rejection.",
	"renderer.exited": "The desktop renderer exited unexpectedly.",
	"mobile.error":
		"The native app recorded a connection, worklet or WebView error. The precise cause is not established.",
	"mobile.camera-denied":
		"Camera permission was denied; manual pairing remains a separate path.",
	"bridge.error": "The mobile tunnel recorded an error.",
	"bridge.refused":
		"The phone bridge refused a local connection because its tunnel limit was reached.",
	"host.error": "The host recorded a server error.",
	"codec.fallback":
		"Playback fell back from Opus. This is a recovery signal, not necessarily a user-visible failure.",
	"codec.main-thread":
		"The listener decoded audio on the main thread because its decode worker was unavailable.",
};
export function supportObservations(report) {
	return report.sources.flatMap((source) => {
		if (source.availability !== "available")
			return [
				{
					role: source.role,
					kind: "missing",
					title: `${source.role} evidence ${source.availability}`,
					detail:
						"No conclusion can be drawn about this process. Collect its report separately if needed.",
				},
			];
		const observations = [];
		for (const [name, description] of Object.entries(signalDescriptions)) {
			const count = source.snapshot.counts[name] ?? 0;
			if (count > 0)
				observations.push({
					role: source.role,
					kind: "signal",
					title: `${name} · ${count} recorded`,
					detail: description,
				});
		}
		const audio = source.snapshot.events.filter(
			(event) => event.name === "audio.sample",
		);
		const maxUnderruns = Math.max(
			0,
			...audio.map((event) => event.values.underruns ?? 0),
		);
		if (maxUnderruns > 0)
			observations.push({
				role: source.role,
				kind: "signal",
				title: `Audio underruns observed · counter reached ${maxUnderruns}`,
				detail:
					"Inspect the playback timeline around recovery. Counters can reset; this is not an affected-session rate.",
			});
		return observations;
	});
}
function measurements(event) {
	const values = Object.entries(event.values)
		.map(
			([key, value]) =>
				`${key}: ${typeof value === "number" ? Number(value.toFixed(3)) : value}`,
		)
		.join(" · ");
	if (event.name === "output.context-state")
		return `${values} (1 running, 2 suspended, 3 closed, 4 interrupted, 0 unknown)`;
	if (event.name === "output.play-failed")
		return `${values} (1 playback not allowed, 0 other failure)`;
	return values;
}
function environmentRows(report) {
	return report.sources
		.map((source) => {
			const env = source.environment;
			return `<tr>
			<th><a href="#report-${h(report.reportId)}">${h(report.reportId)}</a><small>${h(report.symptom)}</small></th>
			<td>${h(report.createdAt)}</td><td>${h(source.role)}</td>
			<td>${h(env?.appVersion ?? "unknown")} / ${h(env?.platform ?? "unknown")}
				<small class="muted">OS ${h(env?.osVersion ?? "unknown")} · ${h(env?.architecture ?? "unknown")}</small></td>
			<td>${h(env?.runtime ?? "unknown")} ${h(env?.runtimeVersion ?? "")}</td>
			<td>${h(source.availability)}</td>
		</tr>`;
		})
		.join("");
}
function signalCard(signal) {
	const style = signal.kind === "missing" ? "gap" : "failure";
	return `<article class="finding ${style}">
		<div class="finding-heading"><a href="#report-${h(signal.reportId)}">${h(signal.reportId)}</a> · ${h(signal.role)}</div>
		<h3>${h(signal.title)}</h3><p>${h(signal.detail)}</p>
	</article>`;
}
function sourceTimeline(source) {
	const snapshot = source.snapshot;
	if (!snapshot) return "";
	const rows = snapshot.events
		.map(
			(event) => `<tr>
		<td>${(event.elapsedMs / 1000).toFixed(3)}s</td>
		<th>${h(event.name)}</th><td>${h(measurements(event))}</td>
	</tr>`,
		)
		.join("");
	return `<div class="subheading"><h3>${h(source.role)} timeline</h3>
		<span>${snapshot.events.length} retained · ${snapshot.evicted} evicted · ${snapshot.suppressed} rate-limited</span></div>
		<div class="table-scroll"><table>
			<thead><tr><th>Elapsed</th><th>Event</th><th>Measurements</th></tr></thead>
			<tbody>${rows}</tbody>
		</table></div>`;
}
function reportPanel(report, index) {
	return `<section id="report-${h(report.reportId)}" class="panel">
		<div class="panel-heading"><div><h2>${h(report.symptom)} · ${h(report.reportId)}</h2>
			<p>Clocks are process-local. Do not align elapsed timestamps between host, listener and mobile.</p></div>
			<a href="report-${index + 1}.json">Sanitized JSON ↗</a></div>
		${report.sources.map(sourceTimeline).join("")}
	</section>`;
}
export function renderSupportDashboard(reports) {
	const styles = readFileSync(
		new URL("./dashboard.css", import.meta.url),
		"utf8",
	);
	const signals = reports.flatMap((report) =>
		supportObservations(report).map((observation) => ({
			...observation,
			reportId: report.reportId,
		})),
	);
	const signalCards =
		signals.map(signalCard).join("") ||
		'<p class="empty">No recognised failure signals in retained events. This does not establish that playback worked.</p>';
	return `<!doctype html><html lang="en"><head>
		<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
		<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
		<title>DiscoFish · Support reports</title><style>${styles}
td small { display: block; }</style>
	</head><body>
	<header class="topbar"><a class="brand" href="#overview">DiscoFish / Support reports</a>
		<span class="local-indicator">Local import · no upload</span></header>
	<main id="overview"><div class="run-heading"><div><div class="eyebrow">User-provided evidence</div>
		<h1>Investigate reported problems</h1>
		<p>${reports.length} imported reports · Observations are not confirmed regressions. No tests were executed by this import.</p>
	</div></div>
	<section class="panel"><div class="panel-heading"><h2>Reports & environments</h2></div>
		<div class="table-scroll"><table>
			<thead><tr><th>Report / symptom</th><th>Collected</th><th>Source</th><th>App / platform</th><th>Runtime</th><th>Evidence</th></tr></thead>
			<tbody>${reports.map(environmentRows).join("")}</tbody>
		</table></div>
	</section>
	<section class="panel"><div class="panel-heading"><h2>Observed signals & missing evidence</h2></div>
		<div class="findings">${signalCards}</div>
	</section>
	${reports.map(reportPanel).join("")}
	<footer>Only selected, submitted sessions are represented. Compare equivalent scenarios across versions; differences between these reports alone do not prove a regression. Recent in-memory events may omit the original failure.</footer>
	</main></body></html>`;
}
