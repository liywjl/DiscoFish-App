const checkLabels = {
	"desktop-tests": "Audio & host behaviour",
	"browser-playback": "Listener playback & recovery",
	"mobile-bridge": "Mobile tunnel & cleanup",
	"mobile-bundle": "Mobile backend bundle",
	"mobile-types": "Mobile types",
	"desktop-types": "Desktop types",
	"build-main": "Production host build",
	"build-renderer": "Production listener build",
	"capacity-local": "Steady delivery",
	"capacity-disruption": "Slow readers & reconnects",
	"capacity-p2p": "Encrypted P2P delivery",
	"lab-tests": "Verification infrastructure",
	"dashboard-ui": "Dashboard interactions",
	style: "Formatting & lint rules",
};
export const checkLabel = (check) => checkLabels[check.name] ?? check.name;
export const isFailure = (status) =>
	["failed", "timed-out", "unavailable", "interrupted"].includes(status);

const finding = (severity, title, detail, next, caseIndex) => ({
	severity,
	title,
	detail,
	next,
	caseIndex,
});

function assertionFindings(check) {
	return (check.evidence?.issues ?? []).map((issue) => {
		const failed = issue.status === "failed";
		return finding(
			failed ? "failure" : "gap",
			issue.title,
			issue.message ||
				`Assertion ${issue.status}; this behaviour has no passing evidence.`,
			failed
				? "Reproduce this assertion using the recorded command; inspect its failure before changing behaviour."
				: "Run this assertion on its required platform, or restore its coverage before relying on this behaviour.",
		);
	});
}

function browserCaseFindings(check) {
	return (check.evidence?.cases ?? []).flatMap((item, caseIndex) => {
		if (item.status === "expected") return [];
		return [
			finding(
				item.status === "unexpected" ? "failure" : "gap",
				`${item.project} · ${item.title}`,
				item.message || `Browser result: ${item.status}`,
				"Open the browser trace and the listener event timeline; replay the recorded browser command.",
				caseIndex,
			),
		];
	});
}

function capacityFindings(check) {
	return (check.evidence?.failures ?? []).map((failure) =>
		finding(
			"failure",
			failure,
			"The capacity harness rejected this scenario.",
			"Compare the affected listeners with the host resource graphs; use the recorded scenario to reproduce.",
		),
	);
}

function commandFailureDetail(check) {
	return (
		check.reason ||
		check.evidence?.errors?.join("\n") ||
		`Command exited ${check.exitCode ?? "without a result"}. No assertion-level explanation was recorded.`
	);
}

function unexplainedFailureFinding(check, explained) {
	const explainedByEvidence = explained.some(
		(item) => item.severity === "failure",
	);
	if (!isFailure(check.status) || explainedByEvidence) return [];
	return [
		finding(
			"failure",
			`${checkLabel(check)} · ${check.status}`,
			commandFailureDetail(check),
			"Inspect the local command log and rerun the recorded command. A failed prerequisite does not establish an application bug.",
		),
	];
}

function skippedCheckFinding(check) {
	if (check.status !== "skipped") return [];
	return [
		finding(
			"gap",
			`${checkLabel(check)} did not run`,
			check.reason || "No result recorded.",
			"Resolve the prerequisite or interruption, then rerun this profile.",
		),
	];
}

function skippedAssertionsFinding(check, earlier) {
	const skipped = check.measurements?.skipped ?? 0;
	if (skipped === 0 || earlier.length > 0) return [];
	return [
		finding(
			"gap",
			`${skipped} skipped assertions in ${checkLabel(check)}`,
			"The suite passed without exercising these assertions.",
			"Open the suite evidence to identify and restore skipped coverage.",
		),
	];
}

function staleEvidenceFinding(check) {
	if (!check.evidenceWarning) return [];
	return [
		finding(
			"gap",
			"Evidence could not be refreshed",
			check.evidenceWarning,
			"Restore the source artifact or rerun the check; retained measurements are historical.",
		),
	];
}

function truncatedAssertionsFinding(check) {
	const recorded = check.evidence?.issueCount ?? 0;
	const shown = check.evidence?.issues?.length ?? 0;
	if (recorded <= shown) return [];
	return [
		finding(
			"gap",
			"More assertion results in source evidence",
			"This dashboard bounds inline assertion details to 30 per suite.",
			"Open the JSON artifact for the complete result set.",
		),
	];
}

function checkFindings(check) {
	const evidence = [
		...assertionFindings(check),
		...browserCaseFindings(check),
		...capacityFindings(check),
	];
	const outcome = [
		...evidence,
		...unexplainedFailureFinding(check, evidence),
		...skippedCheckFinding(check),
	];
	return [
		...outcome,
		...skippedAssertionsFinding(check, outcome),
		...staleEvidenceFinding(check),
		...truncatedAssertionsFinding(check),
	];
}

const failuresFirst = (a, b) =>
	Number(a.severity !== "failure") - Number(b.severity !== "failure");

export function findingsFor(report) {
	return report.checks
		.flatMap((check, checkIndex) =>
			checkFindings(check).map((item) => ({
				...item,
				checkIndex,
				area: checkLabel(check),
			})),
		)
		.sort(failuresFirst);
}

function coverageStatus(checks, expectedCount = checks.length) {
	if (checks.length === 0) return "not run";
	if (checks.some((check) => isFailure(check.status))) return "failed";
	if (
		checks.length < expectedCount ||
		checks.some((check) => check.status !== "passed")
	)
		return "incomplete";
	if (
		checks.some(
			(check) =>
				check.evidenceWarning || (check.measurements?.skipped ?? 0) > 0,
		)
	)
		return "partial";
	return "passed";
}

export function coverageFor(report) {
	const group = (name, names, scope, next) => {
		const checks = report.checks.filter((check) => names.includes(check.name));
		return {
			name,
			status: coverageStatus(checks, names.length),
			scope,
			next,
		};
	};
	const rows = [
		group(
			"Host & audio logic",
			["desktop-tests"],
			"Unit/integration + seeded jitter, drift and stall simulations",
			"pnpm verify:local --profile quick",
		),
		group(
			"Mobile bridge",
			["mobile-bridge"],
			"Real TCP + private encrypted DHT under Node; no native runtime",
			"pnpm verify:local --profile quick",
		),
		group(
			"Load & recovery",
			["capacity-local", "capacity-disruption", "capacity-p2p"],
			"Synthetic audio; loopback steady/disruption/private-P2P scenarios",
			"pnpm verify:local --profile full",
		),
	];
	const browser = report.checks.find(
		(check) => check.name === "browser-playback",
	);
	for (const engine of ["chromium", "firefox", "webkit"]) {
		const cases =
			browser?.evidence?.cases?.filter((item) =>
				item.project?.startsWith(engine),
			) ?? [];
		let status = "not run";
		if (cases.length > 0) {
			status = cases.every((item) => item.status === "expected")
				? "passed"
				: "partial";
			if (cases.some((item) => item.status === "unexpected")) status = "failed";
		}
		rows.push({
			name: `${engine === "webkit" ? "WebKit" : engine[0].toUpperCase() + engine.slice(1)} playback`,
			status,
			scope:
				"Opus decoding, channel switch, pause/resume and socket recovery; synthetic output",
			next: `pnpm verify:local --profile browsers (${engine} must be installed)`,
		});
	}
	return [
		...rows,
		{
			name: "Installed desktop & capture",
			status: "not run",
			scope:
				"Platform-specific · native helper, permissions, packaging and capture driver",
			next: "Build and launch on each target OS. Virtual audio can automate capture/routing; real driver and signed-package checks still need that OS.",
		},
		{
			name: "Native iOS / Android",
			status: "not run",
			scope:
				"Platform-specific · native Bare addons, WebView, permissions and lifecycle",
			next: "Android: local emulator or USB device. iOS: Simulator on a Mac. Automate pairing, denied permissions and foreground recovery there.",
		},
		{
			name: "Audible output & real networks",
			status: "not run",
			scope:
				"Physical · Bluetooth latency, screen lock, Wi-Fi contention and public NAT",
			next: "Use physical listeners and two networks. Record audio to measure skew; emulated timing cannot establish audible synchronisation.",
		},
	];
}

export function bucketSamples(samples, field, divisor = 1, limit = 120) {
	const valid = (samples ?? []).filter(
		(sample) =>
			Number.isFinite(sample.elapsedSeconds) && Number.isFinite(sample[field]),
	);
	const size = Math.max(1, Math.ceil(valid.length / limit));
	const points = [];
	for (let start = 0; start < valid.length; start += size) {
		const bucket = valid.slice(start, start + size);
		points.push({
			time: bucket.at(-1).elapsedSeconds,
			value: Math.max(...bucket.map((sample) => sample[field])) / divisor,
		});
	}
	return points;
}
