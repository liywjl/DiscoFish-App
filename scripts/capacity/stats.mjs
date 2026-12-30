const summedCounters = [
	"audioPackets",
	"opusPackets",
	"pcmPackets",
	"audioBytes",
	"timelineGaps",
	"invalidPackets",
	"unexpectedCloses",
	"errors",
	"arrivalGapsOver250Ms",
];
const transitionKinds = ["channel-change", "reconnect"];

function emptyTotals(clients) {
	const totals = { clients, receivedAudio: 0 };
	for (const name of summedCounters) totals[name] = 0;
	return { ...totals, minAudioSeconds: null, maxArrivalGapMs: 0 };
}

function addListener(totals, record) {
	if (record.audioPackets > 0) totals.receivedAudio++;
	for (const name of summedCounters) totals[name] += record[name];
	totals.minAudioSeconds = Math.min(
		totals.minAudioSeconds ?? Infinity,
		record.audioFrames / 48000,
	);
	totals.maxArrivalGapMs = Math.max(
		totals.maxArrivalGapMs,
		record.maxArrivalGapMs,
	);
}

export function summarizeListeners(records) {
	const totals = emptyTotals(records.length);
	for (const record of records) addListener(totals, record);
	return totals;
}

export const subscriptionCount = (records) =>
	records.reduce((sum, record) => sum + record.subscriptions, 0);

function summarizeTransitions(records, kind) {
	const entries = records
		.flatMap((record) => record.transitions)
		.filter((transition) => transition.kind === kind);
	return {
		kind,
		completed: entries.length,
		maxSubscriptionMs: Math.max(
			0,
			...entries.map((entry) => entry.subscriptionMs ?? 0),
		),
		maxFirstAudioMs: Math.max(0, ...entries.map((entry) => entry.firstAudioMs)),
	};
}

export const transitionSummaries = (records) =>
	transitionKinds.map((kind) => summarizeTransitions(records, kind));
