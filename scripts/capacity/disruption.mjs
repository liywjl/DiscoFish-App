const slowReaderCount = 5;
const transitionGroupSize = 30;
const slowReadersPauseAfterMs = 2000;
const channelChangeAtFraction = 0.3;
const reconnectAtFraction = 0.5;

const isDisruption = (options) => options.scenario === "disruption";

export const isSlowReader = (options, listenerId) =>
	isDisruption(options) && listenerId < slowReaderCount;

export function plannedTransitionCount(options) {
	if (!isDisruption(options)) return 0;
	const healthyListeners = Math.max(0, options.clients - slowReaderCount);
	return Math.min(2 * transitionGroupSize, healthyListeners);
}

export function scheduleDisruption({ fleet, options, channelIds, failures }) {
	if (!isDisruption(options)) return [];
	const durationMs = options.duration * 1000;
	const changing = fleet.records.slice(
		slowReaderCount,
		slowReaderCount + transitionGroupSize,
	);
	const reconnecting = fleet.records.slice(
		slowReaderCount + transitionGroupSize,
		slowReaderCount + 2 * transitionGroupSize,
	);
	return [
		setTimeout(
			() => fleet.pause(fleet.records.filter((record) => record.slow)),
			slowReadersPauseAfterMs,
		),
		setTimeout(
			() => fleet.switchChannels(changing, channelIds),
			durationMs * channelChangeAtFraction,
		),
		setTimeout(
			() =>
				fleet
					.reconnect(reconnecting)
					.catch((error) => failures.push(error.message)),
			durationMs * reconnectAtFraction,
		),
	];
}
