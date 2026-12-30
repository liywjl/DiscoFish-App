export function dashboardFixture() {
	const samples = Array.from({ length: 20 }, (_, index) => ({
		elapsedSeconds: index + 1,
		cpuPercentOneCore: 12 + (index % 4) * 3,
		rssBytes: (80 + index * 2) * 1024 ** 2,
		eventLoopP99Ms: 10 + (index % 3),
	}));
	const scenario = (name, failed = false) => ({
		name,
		status: failed ? "failed" : "passed",
		command: ["pnpm", "verify:local", "--profile", "full"],
		scope: "Simulated dashboard evidence; no capacity test was run",
		durationMs: 22000,
		measurements: {
			minimumAudioSeconds: 20,
			timelineGaps: failed ? 8 : 0,
			invalidPackets: 0,
			unexpectedCloses: 0,
		},
		evidence: {
			options: { clients: 65, duration: 20 },
			healthy: {
				clients: 60,
				receivedAudio: 60,
				maxArrivalGapMs: failed ? 620 : 24,
			},
			failures: failed
				? ["Healthy listeners lost 8 timeline segments during reconnects"]
				: [],
			samples: samples.map((sample, index) => ({
				...sample,
				cpuPercentOneCore:
					failed && index === 12 ? 94 : sample.cpuPercentOneCore,
				eventLoopP99Ms: failed && index === 12 ? 210 : sample.eventLoopP99Ms,
			})),
			clients: [
				{
					id: 9,
					slow: false,
					timelineGaps: failed ? 8 : 0,
					invalidPackets: 0,
					unexpectedCloses: 0,
					errors: 0,
					maxArrivalGapMs: failed ? 620 : 24,
				},
			],
		},
	});
	return {
		schemaVersion: 1,
		fixture: true,
		status: "failed",
		profile: "design fixture",
		seed: 42,
		environment: { platform: "fixture", arch: "fixture" },
		revision: "NOT-A-REAL-RUN",
		startedAt: "Design review only",
		reproduce: "pnpm verify:demo",
		coverageGaps: [
			"All measurements in this fixture are invented to exercise the dashboard. Run verify:local for actual evidence.",
		],
		checks: [
			{
				name: "desktop-tests",
				status: "passed",
				scope: "Fixture assertions",
				command: ["pnpm", "verify:local"],
				durationMs: 9000,
				measurements: { skipped: 1 },
				evidence: {
					issueCount: 1,
					issues: [
						{
							title:
								"Device routing retains shared capture until the last channel stops",
							status: "pending",
							message: "",
						},
					],
				},
			},
			{
				name: "browser-playback",
				status: "failed",
				scope: "Fixture browser playback",
				command: ["pnpm", "verify:local", "--profile", "browsers"],
				durationMs: 42000,
				evidence: {
					cases: [
						{
							title: "playback › Reconnects to the selected channel",
							project: "chromium-desktop",
							status: "expected",
							durationMs: 4000,
							diagnostics: [],
						},
						{
							title: "playback › Reconnects to the selected channel",
							project: "webkit-phone-layout",
							status: "unexpected",
							durationMs: 10000,
							message:
								"Expected an 880 Hz tone after reconnect. No scheduled audio buffer was observed within 10 seconds.",
							diagnostics: [
								{
									source: "listener-diagnostics",
									evicted: 0,
									suppressed: 8,
									events: [
										{ elapsedMs: 42, name: "transport.connected", values: {} },
										{ elapsedMs: 2400, name: "transport.closed", values: {} },
										{
											elapsedMs: 3200,
											name: "transport.connected",
											values: {},
										},
									],
								},
							],
						},
					],
				},
			},
			scenario("capacity-local"),
			scenario("capacity-disruption", true),
			scenario("capacity-p2p"),
		],
	};
}
