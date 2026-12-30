import { plannedTransitionCount } from "./disruption.mjs";

const transitionAllowanceSeconds = (options) =>
	options.scenario === "steady" ? 0.05 : 1;

const everyListenerDeliveredCleanly = (summary) =>
	summary.receivedAudio === summary.clients &&
	summary.timelineGaps === 0 &&
	summary.unexpectedCloses === 0 &&
	summary.invalidPackets === 0 &&
	summary.errors === 0;

const fellBackToPcm = (options, summary) =>
	options.codec === "opus" && summary.pcmPackets > 0;

const expectedPeerCount = (options) =>
	Number(process.env.DISCOFISH_TOTAL_CLIENTS ?? options.clients);

export function capacityAssertions({ options, healthy, host, subscriptions }) {
	const requiredSeconds =
		options.duration - transitionAllowanceSeconds(options);
	const expectedSubscriptions =
		options.clients + plannedTransitionCount(options);
	const expectedPeers = expectedPeerCount(options);
	const usesPeers = options.transport !== "local";
	return [
		{
			name: "Healthy listener delivery",
			passed: everyListenerDeliveredCleanly(healthy),
			detail: `${healthy.receivedAudio}/${healthy.clients} receiving; ${healthy.timelineGaps} timeline gaps, ${healthy.invalidPackets} invalid packets, ${healthy.unexpectedCloses} unexpected closes, ${healthy.errors} errors. All healthy listeners must receive audio without these errors.`,
		},
		{
			name: "Audio duration",
			passed: healthy.minAudioSeconds >= requiredSeconds,
			detail: `Minimum ${healthy.minAudioSeconds}s; required at least ${requiredSeconds}s after the planned transition allowance.`,
		},
		{
			name: "Opus negotiation",
			passed: !fellBackToPcm(options, healthy),
			detail: `${healthy.pcmPackets} PCM packets; an Opus scenario must not fall back to PCM.`,
		},
		{
			name: "P2P connections",
			passed: !usesPeers || host.connectedPeers === expectedPeers,
			detail: `${host.connectedPeers} connected peers; P2P scenarios require ${expectedPeers}.`,
		},
		{
			name: "Planned subscriptions",
			passed: subscriptions === expectedSubscriptions,
			detail: `${subscriptions} subscriptions; expected ${expectedSubscriptions} including planned transitions.`,
		},
	];
}
