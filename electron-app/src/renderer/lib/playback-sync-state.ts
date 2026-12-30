export type PlaybackSyncState =
	| "idle"
	| "connecting"
	| "buffering"
	| "playing"
	| "recovering"
	| "paused"
	| "error";

type SyncHealth = "idle" | "buffering" | "healthy" | "degraded" | "error";

type BufferEvent = {
	type: "buffer";
	queuedSeconds: number;
	targetSeconds: number;
};

export type PlaybackSyncEvent =
	| BufferEvent
	| { type: "scheduled" }
	| { type: "play" }
	| { type: "pause" }
	| { type: "recover" }
	| { type: "resync" }
	| { type: "reset" }
	| { type: "error" };

export interface PlaybackSyncSnapshot {
	state: PlaybackSyncState;
	health: SyncHealth;
	label: string;
	message: string;
	canResync: boolean;
	isAudible: boolean;
}

const SNAPSHOTS: Record<
	PlaybackSyncState,
	Omit<PlaybackSyncSnapshot, "state">
> = {
	idle: {
		health: "idle",
		label: "Ready",
		message: "Select a channel to start listening.",
		canResync: false,
		isAudible: false,
	},
	connecting: {
		health: "idle",
		label: "Connecting",
		message: "Connecting to the host.",
		canResync: false,
		isAudible: false,
	},
	buffering: {
		health: "buffering",
		label: "Syncing audio",
		message: "Building a short buffer before playback.",
		canResync: false,
		isAudible: false,
	},
	playing: {
		health: "healthy",
		label: "Playing",
		message: "Audio is synced.",
		canResync: true,
		isAudible: true,
	},
	recovering: {
		health: "degraded",
		label: "Resyncing",
		message: "Rebuilding the audio buffer.",
		canResync: true,
		isAudible: false,
	},
	paused: {
		health: "idle",
		label: "Paused",
		message: "Playback is paused.",
		canResync: false,
		isAudible: false,
	},
	error: {
		health: "error",
		label: "Playback error",
		message: "Audio needs to reconnect.",
		canResync: true,
		isAudible: false,
	},
};

function isInactive(state: PlaybackSyncState): boolean {
	return state === "idle" || state === "paused";
}

function isHalted(state: PlaybackSyncState): boolean {
	return isInactive(state) || state === "error";
}

function stateAfterBuffering(
	state: PlaybackSyncState,
	{ queuedSeconds, targetSeconds }: BufferEvent,
): PlaybackSyncState {
	if (isHalted(state)) return state;
	if (state === "playing") return queuedSeconds > 0 ? "playing" : "buffering";
	return queuedSeconds >= targetSeconds ? "playing" : "buffering";
}

function stateAfterRecovery(state: PlaybackSyncState): PlaybackSyncState {
	return isInactive(state) ? "buffering" : "recovering";
}

const TRANSITIONS: Record<
	Exclude<PlaybackSyncEvent["type"], "buffer">,
	(state: PlaybackSyncState) => PlaybackSyncState
> = {
	// Audio on the shared timeline plays at its target however little of the
	// target delay is left after network latency, so no buffer level applies.
	scheduled: (state) => (isHalted(state) ? state : "playing"),
	play: (state) => (isInactive(state) ? "buffering" : state),
	pause: () => "paused",
	recover: stateAfterRecovery,
	// The diagnostics panel offers this at any time, and resyncing doesn't start
	// anything: the listener would otherwise read as playing while paused.
	resync: (state) => (state === "paused" ? state : stateAfterRecovery(state)),
	reset: (state) => (isInactive(state) ? state : "buffering"),
	error: () => "error",
};

export function transitionPlaybackSyncState(
	state: PlaybackSyncState,
	event: PlaybackSyncEvent,
): PlaybackSyncState {
	if (event.type === "buffer") return stateAfterBuffering(state, event);
	return TRANSITIONS[event.type](state);
}

export function getPlaybackSyncSnapshot(
	state: PlaybackSyncState,
	isDegraded = false,
): PlaybackSyncSnapshot {
	const base = SNAPSHOTS[state];
	if (state === "playing" && isDegraded) {
		return {
			state,
			...base,
			health: "degraded",
			label: "Sync needs attention",
			message: "Audio is playing, but the buffer is running thin.",
			canResync: true,
		};
	}
	return { state, ...base };
}
