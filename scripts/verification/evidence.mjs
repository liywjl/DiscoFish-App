import { readFileSync } from "node:fs";
import path from "node:path";

const maxDetails = 30;
const escapeCharacter = String.fromCharCode(0x1b);
const terminalColour = new RegExp(`${escapeCharacter}\\[[0-9;]*m`, "g");
const excerpt = (text) =>
	String(text ?? "")
		.replace(terminalColour, "")
		.slice(0, 3000);

const isDiagnosticAttachment = (attachment) =>
	attachment.name.endsWith("-diagnostics") && attachment.body;

function parseDiagnostic(attachment) {
	try {
		const snapshot = JSON.parse(
			Buffer.from(attachment.body, "base64").toString(),
		);
		if (!snapshot?.events) return [];
		return [
			{
				source: attachment.name,
				...snapshot,
				events: snapshot.events.slice(-256),
			},
		];
	} catch {
		/* A failed attachment must not hide the test result. */
		return [];
	}
}

function diagnosticsFrom(result) {
	return (result?.attachments ?? [])
		.filter(isDiagnosticAttachment)
		.flatMap(parseDiagnostic);
}

function browserStatus(test, result) {
	const expectedWithoutPassing =
		test.status === "expected" && result?.status !== "passed";
	if (expectedWithoutPassing) return `expected ${result?.status ?? "missing"}`;
	return test.status;
}

function toBrowserCase(titles, spec, test) {
	const result = test.results?.at(-1);
	const errors = result?.errors?.map((error) => error.message ?? error.value);
	return {
		title: [...titles, spec.title].join(" › "),
		project: test.projectName,
		status: browserStatus(test, result),
		durationMs: result?.duration,
		message: excerpt(errors?.join("\n")),
		diagnostics: diagnosticsFrom(result),
	};
}

function browserCases(suites, parents = []) {
	return suites.flatMap((suite) => {
		const titles = [...parents, suite.title];
		const cases = (suite.specs ?? []).flatMap((spec) =>
			(spec.tests ?? []).map((test) => toBrowserCase(titles, spec, test)),
		);
		return [...cases, ...browserCases(suite.suites ?? [], titles)];
	});
}

function desktopEvidence(check, read) {
	const result = read("desktop-results.json");
	check.artifacts = ["desktop-results.json"];
	check.measurements = {
		passed: result.numPassedTests,
		failed: result.numFailedTests,
		skipped: result.numPendingTests,
	};
	const issues = result.testResults.flatMap((suite) =>
		suite.assertionResults
			.filter((assertion) => assertion.status !== "passed")
			.map((assertion) => ({
				title: assertion.fullName,
				status: assertion.status,
				message: excerpt(assertion.failureMessages?.join("\n")),
			})),
	);
	check.evidence = {
		issues: issues.slice(0, maxDetails),
		issueCount: issues.length,
	};
	if (result.numFailedTests > 0 || result.success === false)
		check.status = "failed";
}

const browserResultFiles = {
	"browser-playback": "browser-results.json",
	"dashboard-ui": "dashboard-results.json",
};

function browserEvidence(check, read) {
	const filename = browserResultFiles[check.name];
	const result = read(filename);
	check.artifacts = [filename];
	if (check.name === "browser-playback")
		check.artifacts.unshift("browser-report/index.html");
	check.measurements = result.stats;
	check.evidence = {
		cases: browserCases(result.suites ?? []),
		errors: (result.errors ?? []).map((error) => excerpt(error.message)),
	};
	if (result.stats.unexpected > 0 || result.errors?.length)
		check.status = "failed";
}

function capacityFailures(result) {
	const failedAssertions = (result.assertions ?? [])
		.filter((assertion) => !assertion.passed)
		.map((assertion) => `${assertion.name}: ${assertion.detail}`);
	return [...result.failures, ...failedAssertions]
		.map(excerpt)
		.slice(0, maxDetails);
}

const listenerEvidence = ({
	id,
	slow,
	audioFrames,
	timelineGaps,
	invalidPackets,
	unexpectedCloses,
	errors,
	maxArrivalGapMs,
}) => ({
	id,
	slow,
	audioFrames,
	timelineGaps,
	invalidPackets,
	unexpectedCloses,
	errors,
	maxArrivalGapMs,
});

function capacityEvidence(check, read) {
	const result = read(`${check.name}.json`);
	check.artifacts = [`${check.name}.json`];
	check.measurements = {
		passed: result.passed,
		minimumAudioSeconds: result.healthy.minAudioSeconds,
		timelineGaps: result.healthy.timelineGaps,
		invalidPackets: result.healthy.invalidPackets,
		unexpectedCloses: result.healthy.unexpectedCloses,
		peakHostRssBytes: result.host.peakRssBytes,
		hostCpuPercentOneCore: result.host.cpuPercentOneCore,
	};
	check.evidence = {
		options: {
			clients: result.options.clients,
			duration: result.options.duration,
			scenario: result.options.scenario,
			transport: result.options.transport,
		},
		healthy: result.healthy,
		slow: result.slow,
		samples: result.host.samples,
		failures: capacityFailures(result),
		clients: result.clients.map(listenerEvidence),
	};
	if (result.passed !== true) check.status = "failed";
}

function evidenceCollectorFor(check) {
	if (check.name === "desktop-tests") return desktopEvidence;
	if (check.name in browserResultFiles) return browserEvidence;
	if (check.name.startsWith("capacity-")) return capacityEvidence;
	return null;
}

export function collectEvidence(check, directory) {
	const read = (filename) =>
		JSON.parse(readFileSync(path.join(directory, filename), "utf8"));
	evidenceCollectorFor(check)?.(check, read);
}

export function refreshEvidence(directory, report) {
	const refreshed = structuredClone(report);
	if (report.fixture) return refreshed;
	for (const check of refreshed.checks) {
		if (["pending", "skipped"].includes(check.status)) continue;
		try {
			collectEvidence(check, directory);
		} catch {
			check.evidenceWarning =
				"Source artifact is missing or invalid. Displaying retained measurements; inspect the command log.";
		}
	}
	return refreshed;
}

export function analysisSummary(report) {
	return {
		...report,
		checks: report.checks.map(({ log, evidence, ...check }) => ({
			...check,
			evidence: evidence && {
				options: evidence.options,
				healthy: evidence.healthy,
				slow: evidence.slow,
				issueCount: evidence.issueCount,
				issues: evidence.issues?.map(({ message, ...issue }) => issue),
				cases: evidence.cases?.map(({ message, diagnostics, ...item }) => item),
			},
		})),
	};
}
