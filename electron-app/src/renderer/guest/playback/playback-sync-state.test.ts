import { describe, expect, it } from "vitest";
import {
	getPlaybackSyncSnapshot,
	type PlaybackSyncState,
	transitionPlaybackSyncState,
} from "./playback-sync-state";

describe("transitionPlaybackSyncState", () => {
	it("keeps buffering until the target buffer is reached", () => {
		const state = transitionPlaybackSyncState("buffering", {
			type: "buffer",
			queuedSeconds: 0.8,
			targetSeconds: 1.5,
		});

		expect(state).toBe("buffering");
	});

	it("starts playing once the target buffer is reached", () => {
		const state = transitionPlaybackSyncState("buffering", {
			type: "buffer",
			queuedSeconds: 1.5,
			targetSeconds: 1.5,
		});

		expect(state).toBe("playing");
	});

	it("starts playing when audio is scheduled on the shared timeline", () => {
		expect(
			transitionPlaybackSyncState("buffering", { type: "scheduled" }),
		).toBe("playing");
		expect(
			transitionPlaybackSyncState("recovering", { type: "scheduled" }),
		).toBe("playing");
		expect(transitionPlaybackSyncState("paused", { type: "scheduled" })).toBe(
			"paused",
		);
	});

	it("pauses from active playback", () => {
		expect(transitionPlaybackSyncState("playing", { type: "pause" })).toBe(
			"paused",
		);
	});

	it("returns to buffering after play from pause", () => {
		expect(transitionPlaybackSyncState("paused", { type: "play" })).toBe(
			"buffering",
		);
	});

	it("enters recovering for recoverable sync problems", () => {
		const events = ["recover", "resync"] as const;

		for (const type of events) {
			expect(transitionPlaybackSyncState("playing", { type })).toBe(
				"recovering",
			);
		}
	});

	it("rebuffers active playback on reset", () => {
		expect(transitionPlaybackSyncState("playing", { type: "reset" })).toBe(
			"buffering",
		);
		expect(transitionPlaybackSyncState("recovering", { type: "reset" })).toBe(
			"buffering",
		);
	});

	it("stays paused through a manual resync", () => {
		expect(transitionPlaybackSyncState("paused", { type: "resync" })).toBe(
			"paused",
		);
	});

	it("keeps paused and idle playback where it is on reset", () => {
		expect(transitionPlaybackSyncState("paused", { type: "reset" })).toBe(
			"paused",
		);
		expect(transitionPlaybackSyncState("idle", { type: "reset" })).toBe("idle");
	});

	it("holds halted states while buffer levels change", () => {
		for (const state of ["idle", "paused", "error"] as const) {
			expect(
				transitionPlaybackSyncState(state, {
					type: "buffer",
					queuedSeconds: 2,
					targetSeconds: 1.5,
				}),
			).toBe(state);
		}
	});

	it("rebuffers playing audio once the queue runs dry", () => {
		expect(
			transitionPlaybackSyncState("playing", {
				type: "buffer",
				queuedSeconds: 0,
				targetSeconds: 1.5,
			}),
		).toBe("buffering");
	});

	it("reports errors explicitly", () => {
		expect(transitionPlaybackSyncState("playing", { type: "error" })).toBe(
			"error",
		);
	});
});

describe("getPlaybackSyncSnapshot", () => {
	it("derives status labels and actions for each state", () => {
		const cases: Array<[PlaybackSyncState, string, boolean]> = [
			["idle", "Ready", false],
			["connecting", "Connecting", false],
			["buffering", "Syncing audio", false],
			["playing", "Playing", true],
			["recovering", "Resyncing", true],
			["paused", "Paused", false],
			["error", "Playback error", true],
		];

		for (const [state, label, canResync] of cases) {
			const snapshot = getPlaybackSyncSnapshot(state);
			expect(snapshot.state).toBe(state);
			expect(snapshot.label).toBe(label);
			expect(snapshot.canResync).toBe(canResync);
		}
	});

	it("marks playing state as degraded when sync health is poor", () => {
		const snapshot = getPlaybackSyncSnapshot("playing", true);

		expect(snapshot.health).toBe("degraded");
		expect(snapshot.label).toBe("Sync needs attention");
		expect(snapshot.canResync).toBe(true);
	});
});
