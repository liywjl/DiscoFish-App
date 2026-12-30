import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
	bucketSamples,
	checkLabel,
	coverageFor,
	findingsFor,
	isFailure,
} from "./dashboard-model.mjs";
import { analysisSummary } from "./evidence.mjs";

export { collectEvidence } from "./evidence.mjs";

export function escapeHtml(value) {
	return String(value ?? "").replace(
		/[&<>"']/g,
		(character) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				character
			],
	);
}
const h = escapeHtml;
const number = (value, digits = 0) =>
	Number.isFinite(value)
		? value.toLocaleString("en-GB", { maximumFractionDigits: digits })
		: "—";
const badge = (status) =>
	`<span class="badge ${h(status.replaceAll(" ", "-"))}">${h(status)}</span>`;

export function artifactLink(filename, label = filename) {
	if (
		typeof filename !== "string" ||
		!/^[a-zA-Z0-9_./-]+$/.test(filename) ||
		filename.startsWith("/") ||
		filename.split("/").includes("..")
	)
		return "";
	return `<a href="${h(filename)}">${h(label)} ↗</a>`;
}
const inspect = (index, label = "Inspect evidence", caseIndex) =>
	`<button class="text-button" data-inspect="${index}" ${caseIndex === undefined ? "" : `data-case="${caseIndex}"`}>${h(label)} <span aria-hidden="true">↗</span></button>`;

function renderFindings(findings) {
	if (!findings.length)
		return '<div class="empty"><span class="good">✓</span><div><strong>No failures recorded</strong><p>Check the coverage matrix before deciding what to release.</p></div></div>';
	return findings
		.map(
			(
				finding,
			) => `<article class="finding ${finding.severity}" data-severity="${finding.severity}">
		<div class="finding-heading">${badge(finding.severity === "failure" ? "failed" : "coverage gap")}<span>${h(finding.area)}</span>${inspect(finding.checkIndex, "Inspect evidence", finding.caseIndex)}</div>
		<h3>${h(finding.title)}</h3><pre class="failure-excerpt">${h(finding.detail)}</pre>
		<p class="next"><strong>Next</strong> ${h(finding.next)}</p></article>`,
		)
		.join("");
}

function renderChart(samples, field, label, unit, divisor = 1) {
	const points = bucketSamples(samples, field, divisor);
	if (!points.length)
		return `<div class="chart"><h3>${label}</h3><p>No samples recorded</p></div>`;
	const peak = Math.max(...points.map((point) => point.value));
	const maxTime = Math.max(1, points.at(-1).time);
	const ceiling = peak > 0 ? peak * 1.15 : 1;
	const coords = points
		.map(
			(point) =>
				`${((point.time / maxTime) * 300).toFixed(2)},${(88 - (point.value / ceiling) * 78).toFixed(2)}`,
		)
		.join(" ");
	return `<div class="chart"><h3>${label}</h3><strong>${number(peak, 1)} <small>${unit} peak</small></strong>
		<svg viewBox="0 0 300 100" role="img" aria-label="${h(`${label}: peak ${number(peak, 1)} ${unit} over ${number(maxTime, 1)} seconds`)}"><path class="gridline" d="M0 10H300 M0 49H300 M0 88H300"/><polygon class="chart-fill" points="0,88 ${coords} 300,88"/><polyline points="${coords}"/></svg>
		<div class="axis"><span>0s</span><span>${number(maxTime, 1)}s</span></div></div>`;
}

function renderCapacity(report) {
	const scenarios = report.checks
		.map((check, index) => ({ check, index }))
		.filter(({ check }) => check.name.startsWith("capacity-"));
	if (!scenarios.length)
		return '<div class="empty"><div><strong>Load evidence not collected</strong><p>Run <code>pnpm verify:local --profile full</code> for steady delivery, slow readers, reconnects and private P2P.</p></div></div>';
	const firstFailure = scenarios.findIndex(({ check }) =>
		isFailure(check.status),
	);
	const selectedScenario = Math.max(0, firstFailure);
	const rows = scenarios
		.map(({ check, index }, position) => {
			const metrics = check.measurements ?? {};
			const healthy = check.evidence?.healthy;
			return `<tr><th><button class="scenario-button" aria-label="${h(checkLabel(check))}" data-scenario="${index}" aria-pressed="${position === selectedScenario}">${h(checkLabel(check))}</button><small>${number(check.evidence?.options?.clients)} listeners · ${number(check.evidence?.options?.duration)}s</small></th>
		<td>${badge(check.status)}</td><td>${number(healthy?.receivedAudio)} / ${number(healthy?.clients)}</td><td>${number(metrics.minimumAudioSeconds, 1)}s</td><td class="${metrics.timelineGaps > 0 ? "bad" : ""}">${number(metrics.timelineGaps)}</td><td>${number(metrics.invalidPackets)}</td><td>${number(metrics.unexpectedCloses)}</td><td>${number(healthy?.maxArrivalGapMs, 1)}ms</td></tr>`;
		})
		.join("");
	const charts = scenarios
		.map(
			(
				{ check, index },
				position,
			) => `<div class="scenario-detail" data-scenario-detail="${index}" ${position === selectedScenario ? "" : "hidden"}>
		<div class="subheading"><h3>${h(checkLabel(check))} · host resources</h3>${inspect(index, "Listeners & raw evidence")}</div><div class="charts">
		${renderChart(check.evidence?.samples, "cpuPercentOneCore", "CPU · one core", "%")}
		${renderChart(check.evidence?.samples, "rssBytes", "Resident memory", "MiB", 1024 ** 2)}
		${renderChart(check.evidence?.samples, "eventLoopP99Ms", "Event loop · p99", "ms")}</div>
		<p class="caption">Each scenario has its own elapsed clock. Graphs use bucket maxima (up to 120 points); axes scale independently. Memory is the host process only, not the whole lab.</p></div>`,
		)
		.join("");
	return `${charts}<div class="table-scroll"><table class="capacity"><thead><tr><th>Scenario · select to compare</th><th>Result</th><th>Receiving¹</th><th>Min. audio</th><th>Gaps</th><th>Bad packets</th><th>Disconnects</th><th>Max. arrival gap</th></tr></thead><tbody>${rows}</tbody></table></div>
		<p class="caption">¹ Healthy listeners only. Intentionally slow readers are separated in the evidence panel. Arrival delay is a measurement, not an assertion threshold.</p>`;
}

function renderBrowser(report) {
	const index = report.checks.findIndex(
		(check) => check.name === "browser-playback",
	);
	const cases = report.checks[index]?.evidence?.cases ?? [];
	if (!cases.length)
		return '<p class="empty">No browser case evidence. Run the browser profile, or reopen this report with its source artifacts present.</p>';
	const projects = [...new Set(cases.map((item) => item.project))];
	const titles = [...new Set(cases.map((item) => item.title))];
	return `<div class="table-scroll"><table><thead><tr><th>Observed behaviour</th>${projects.map((project) => `<th>${h(project.replaceAll("-", " "))}</th>`).join("")}</tr></thead><tbody>${titles
		.map(
			(title) =>
				`<tr><th>${h(title.split(" › ").slice(1).join(" › ") || title)}</th>${projects
					.map((project) => {
						const item = cases.find(
							(entry) => entry.project === project && entry.title === title,
						);
						if (!item) return `<td>${badge("not run")}</td>`;
						const status = item.status === "expected" ? "passed" : item.status;
						return `<td><button class="case-button" aria-label="${h(`${project} · ${title} · ${status}`)}" data-inspect="${index}" data-case="${cases.indexOf(item)}">${badge(status)} <small>${number((item.durationMs ?? 0) / 1000, 1)}s ↗</small></button></td>`;
					})
					.join("")}</tr>`,
		)
		.join(
			"",
		)}</tbody></table></div><p class="caption">Select a result for its listener and host event timelines. Phone-sized browser windows verify layout; they do not run the native mobile app.</p>`;
}

function renderCoverage(report) {
	return `<div class="table-scroll"><table class="coverage"><thead><tr><th>Capability</th><th>This run</th><th>What the evidence covers</th><th>How to close the gap / repeat</th></tr></thead><tbody>${coverageFor(
		report,
	)
		.map(
			(row) =>
				`<tr><th>${h(row.name)}</th><td>${badge(row.status)}</td><td>${h(row.scope)}</td><td>${h(row.next)}</td></tr>`,
		)
		.join("")}</tbody></table></div>`;
}

function renderDiagnostics(item) {
	return (item.diagnostics ?? [])
		.map(
			(
				snapshot,
			) => `<h4>${h(snapshot.source)}</h4><p class="caption">Process-local elapsed clock · ${number(snapshot.evicted)} evicted · ${number(snapshot.suppressed)} rate-limited. Expected reconnect events are not automatically failures.</p>
		<div class="table-scroll"><table class="events"><thead><tr><th>Elapsed</th><th>Event</th><th>Measurements</th></tr></thead><tbody>${snapshot.events
			.map(
				(event) =>
					`<tr><td>${number(event.elapsedMs / 1000, 3)}s</td><th>${h(event.name)}</th><td>${h(
						Object.entries(event.values ?? {})
							.map(
								([key, value]) =>
									`${key}: ${typeof value === "number" ? number(value, 3) : value}`,
							)
							.join(" · "),
					)}</td></tr>`,
			)
			.join("")}</tbody></table></div>`,
		)
		.join("");
}

function renderCheckDetails(check, index) {
	const clients = [...(check.evidence?.clients ?? [])].sort(
		(a, b) =>
			b.timelineGaps +
			b.errors +
			b.invalidPackets +
			b.unexpectedCloses -
			(a.timelineGaps + a.errors + a.invalidPackets + a.unexpectedCloses),
	);
	return `<template id="evidence-${index}"><div class="evidence-heading">${badge(check.status)}<h2>${h(checkLabel(check))}</h2><p>${h(check.scope)}</p></div>
		<h3>Reproduce this check</h3><pre>${h(check.command?.join(" "))}</pre><div class="artifact-links">${artifactLink(check.log, "Command log")}${(check.artifacts ?? []).map((artifact) => artifactLink(artifact)).join("")}</div>
		${check.reason ? `<p>${h(check.reason)}</p>` : ""}${check.truncated ? "<p>Command output was capped; see the retained log.</p>" : ""}
		${check.measurements ? `<details><summary>Recorded measurements</summary><pre>${h(JSON.stringify(check.measurements, null, 2))}</pre></details>` : ""}
		${(check.evidence?.cases ?? []).map((item, caseIndex) => `<section class="case-evidence" data-case-evidence="${caseIndex}"><h3>${h(item.project)} · ${h(item.title)}</h3>${badge(item.status)}${item.message ? `<pre>${h(item.message)}</pre>` : ""}${renderDiagnostics(item)}</section>`).join("")}
		${clients.length ? `<h3>Listener delivery</h3><p class="caption">Problematic listeners first. Slow readers are deliberately stalled; their gaps do not fail healthy-listener assertions.</p><div class="table-scroll"><table><thead><tr><th>Listener</th><th>Role</th><th>Gaps</th><th>Bad packets</th><th>Disconnects</th><th>Errors</th><th>Arrival max.</th></tr></thead><tbody>${clients.map((client) => `<tr><th>${number(client.id)}</th><td>${client.slow ? "Slow reader" : "Healthy"}</td><td>${number(client.timelineGaps)}</td><td>${number(client.invalidPackets)}</td><td>${number(client.unexpectedCloses)}</td><td>${number(client.errors)}</td><td>${number(client.maxArrivalGapMs, 1)}ms</td></tr>`).join("")}</tbody></table></div>` : ""}</template>`;
}

export function renderReport(report) {
	const findings = findingsFor(report);
	const failures = report.checks.filter((check) =>
		isFailure(check.status),
	).length;
	const gaps = findings.filter((finding) => finding.severity === "gap").length;
	const passed = report.checks.filter(
		(check) => check.status === "passed",
	).length;
	let headline = "Local checks passed";
	if (report.status === "running") headline = "Verification in progress";
	else if (failures || report.status !== "passed")
		headline = "Local verification needs attention";
	const tone = failures ? "failed" : "passed";
	const styles = readFileSync(
		new URL("./dashboard.css", import.meta.url),
		"utf8",
	);
	const script = readFileSync(
		new URL("./dashboard.js", import.meta.url),
		"utf8",
	);
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
		<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
		<title>DiscoFish · Verification dashboard</title><style>${styles}</style></head><body>
		<header class="topbar"><a class="brand" href="#overview"><span class="brand-mark">≋</span> DiscoFish <span> / Local lab</span></a><nav aria-label="Report sections"><a href="#findings">Findings</a><a href="#delivery">Delivery</a><a href="#coverage">Coverage</a></nav><span class="local-indicator">● On this machine</span></header>
		<main id="overview">${report.fixture ? '<div class="fixture-banner">DESIGN FIXTURE · Simulated failures for dashboard review. Not release evidence.</div>' : ""}
		<div class="run-heading"><div><div class="eyebrow">Release verification / ${h(report.profile)}</div><h1>${headline}</h1><p>Release coverage incomplete · ${h(report.environment.platform)} / ${h(report.environment.arch)} · ${h(report.startedAt)}</p></div><div class="run-actions">${artifactLink("summary.json", "Run JSON")}${artifactLink("analysis-input.json", "LLM input")}</div></div>
		<div class="metrics"><a href="#findings" class="metric ${tone}"><span>Failing checks</span><strong>${failures}</strong><small>${failures ? "Inspect observed failures below" : "No failed commands recorded"}</small></a><a href="#findings" class="metric warning"><span>Coverage findings</span><strong>${gaps}</strong><small>Skipped assertions / missing evidence</small></a><a href="#checks" class="metric"><span>Checks completed</span><strong>${passed}<small> / ${report.checks.length} passed</small></strong><small>${report.status === "running" ? "Refresh to see updated results" : "For this profile and environment"}</small></a><a href="#coverage" class="metric"><span>Native release coverage</span><strong class="text-value">Unverified</strong><small>Platform and device checks remain</small></a></div>
		<section class="panel" id="findings"><div class="panel-heading"><div><h2>What needs attention <span class="count">${findings.length}</span></h2><p>Observed failures and missing assertions, with the next investigation step.</p></div><div class="segmented" aria-label="Filter findings"><button data-filter="all" aria-pressed="true">All</button><button data-filter="failure" aria-pressed="false">Failures</button><button data-filter="gap" aria-pressed="false">Coverage</button></div></div><div class="findings">${renderFindings(findings)}</div><p class="filter-empty" hidden>No findings in this category.</p></section>
		<section class="panel" id="delivery"><div class="panel-heading"><div><h2>Audio delivery under load</h2><p>Compare healthy listener delivery, then inspect the host during each scenario.</p></div><span class="label">SYNTHETIC · LOOPBACK</span></div>${renderCapacity(report)}</section>
		<section class="panel" id="playback"><div class="panel-heading"><div><h2>Playback & recovery</h2><p>Behaviour by browser environment, with diagnostic timelines one click away.</p></div></div>${renderBrowser(report)}</section>
		<section class="panel" id="coverage"><div class="panel-heading"><div><h2>Release coverage map</h2><p>“Passed” applies only to the scope shown. Missing environments remain visible.</p></div></div>${renderCoverage(report)}<details class="legacy-gaps"><summary>Recorded scope notes</summary><ul>${(report.coverageGaps ?? []).map((gap) => `<li>${h(gap)}</li>`).join("")}</ul></details></section>
		<section class="panel" id="checks"><div class="panel-heading"><div><h2>Execution ledger</h2><p>Commands and artifacts for reproducing a specific check.</p></div><label class="search">Find a check <input type="search" id="check-search" placeholder="Name or status…"></label></div><div class="table-scroll"><table><thead><tr><th>Check</th><th>Status</th><th>Duration</th><th>Evidence</th></tr></thead><tbody>${report.checks.map((check, index) => `<tr data-check="${h(`${checkLabel(check)} ${check.name} ${check.status}`.toLowerCase())}"><th>${h(checkLabel(check))}<small>${h(check.name)}</small></th><td>${badge(check.status)}</td><td>${number(check.durationMs / 1000, 1)}s</td><td>${inspect(index)}</td></tr>`).join("")}</tbody></table></div><p id="search-empty" hidden>No checks match your search.</p></section>
		<footer><details><summary>Run provenance & reproduction</summary><p>Revision <code>${h(report.revision)}</code>${report.dirty ? " · working tree modified" : " · clean working tree"} · Seed ${h(report.seed)}</p><pre>${h(report.reproduce)}</pre></details><p>Local artifacts only. Logs, assertion messages and traces may contain sensitive data; review before sharing. No subscriptions or background services.</p></footer>
		${report.checks.map(renderCheckDetails).join("")}</main>
		<dialog id="evidence-dialog" aria-labelledby="dialog-title"><div class="dialog-bar"><strong id="dialog-title">Evidence inspector</strong><button id="close-dialog" aria-label="Close evidence inspector">Close ×</button></div><div id="evidence-content"></div></dialog>
		<script>${script}</script></body></html>`;
}

export function writeReport(directory, report) {
	writeFileSync(
		path.join(directory, "summary.json"),
		`${JSON.stringify(report, null, 2)}\n`,
		{ mode: 0o600 },
	);
	writeFileSync(
		path.join(directory, "analysis-input.json"),
		`${JSON.stringify(analysisSummary(report), null, 2)}\n`,
		{ mode: 0o600 },
	);
	writeFileSync(path.join(directory, "index.html"), renderReport(report), {
		mode: 0o600,
	});
}
