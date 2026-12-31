import { vi } from "vitest";
import type { RecorderEvent } from "../../../../shared/recorder-messages";
import { FRAME_BYTES } from "../audio-frames";
import { LinuxCaptures } from "../captures";
import * as installedApps from "../installed-apps";
import * as pipewire from "../pipewire";
import * as processes from "../processes";
import * as recorder from "../pw-record";
import * as runningApps from "../running-apps";

export type FakeRecorder = {
	serial: number;
	isStopped: boolean;
	sendAudio(audio: Buffer): void;
};

export function createCaptures() {
	const events: RecorderEvent[] = [];
	const frames: Buffer[] = [];
	const errors: string[] = [];
	const captures = new LinuxCaptures({
		send: (event) => events.push(event),
		sendFrame: (frame) => frames.push(frame),
		onError: (message) => errors.push(message),
	});
	return { captures, events, frames, errors };
}

export function fakeRecorders(): FakeRecorder[] {
	const recorders: FakeRecorder[] = [];
	vi.spyOn(recorder, "startPwRecord").mockImplementation(
		({ serial, onAudio }) => {
			let hasReceivedAudio = false;
			const fake: FakeRecorder = {
				serial,
				isStopped: false,
				sendAudio(audio) {
					hasReceivedAudio = true;
					onAudio(audio);
				},
			};
			recorders.push(fake);
			return {
				get hasReceivedAudio() {
					return hasReceivedAudio;
				},
				stop() {
					fake.isStopped = true;
				},
			};
		},
	);
	return recorders;
}

export function serialsOf(recorders: FakeRecorder[]): number[] {
	return recorders.map(({ serial }) => serial);
}

export function serialsBeingRecorded(recorders: FakeRecorder[]): number[] {
	return serialsOf(recorders.filter(({ isStopped }) => !isStopped));
}

export function sharedStreamIds(events: RecorderEvent[]): string[] {
	const shared = new Set<string>();
	for (const event of events) {
		if (event.type === "register_stream") shared.add(event.streamId);
		if (event.type === "stop_stream") shared.delete(event.streamId);
	}
	return [...shared];
}

export function audioAt(level: number): Buffer {
	const audio = Buffer.alloc(FRAME_BYTES);
	for (let at = 0; at < FRAME_BYTES; at += 4) audio.writeFloatLE(level, at);
	return audio;
}

export function audioStream(
	serial: number,
	details: Partial<pipewire.AudioTarget> = {},
): pipewire.AudioTarget {
	return {
		serial,
		appName: "Player",
		title: "Audio",
		pid: serial,
		binary: null,
		...details,
	};
}

export function fakeAudioGraph(streams: pipewire.AudioTarget[]) {
	return vi
		.spyOn(pipewire, "dumpAudioGraph")
		.mockResolvedValue({ system: null, streams });
}

export function fakeRunningApps(apps: runningApps.RunningApp[]) {
	vi.spyOn(processes, "loadAncestry").mockResolvedValue(() => false);
	vi.spyOn(installedApps, "loadDesktopApps").mockResolvedValue(new Map());
	return vi.spyOn(runningApps, "listRunningApps").mockResolvedValue(apps);
}
