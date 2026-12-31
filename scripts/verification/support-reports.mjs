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

function supportObservations(report) {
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

function describeEnvironment({ role, environment }) {
	if (!environment) return `  ${role}: app and system unknown`;
	const { appVersion, platform, osVersion, architecture } = environment;
	return `  ${role}: DiscoFish ${appVersion} on ${platform} ${osVersion} (${architecture})`;
}

export function describeSupportReport(report) {
	const observations = supportObservations(report).map(
		({ role, title, detail }) => `  ${role}: ${title}. ${detail}`,
	);
	return [
		`${report.reportId}: ${report.symptom}, collected ${report.createdAt}`,
		...report.sources.map(describeEnvironment),
		...(observations.length > 0
			? observations
			: [
					"  No known failure signals. That doesn't establish that playback worked.",
				]),
	].join("\n");
}
