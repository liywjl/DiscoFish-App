// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ spawn: vi.fn(), existsSync: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("node:fs", () => ({ default: { existsSync: mocks.existsSync } }));

import { MacRecorder, resolveMacRecorderPath } from "./mac-recorder";

class FakeChild extends EventEmitter {
	exitCode: number | null = null;
	killed = false;
	stdout = new EventEmitter();
	stderr = new EventEmitter();
	kill = vi.fn(() => {
		this.killed = true;
		return true;
	});
}

describe("MacRecorder lifecycle", () => {
	let recorder: MacRecorder;
	let children: FakeChild[];
	const error = vi.fn();
	const failed = vi.fn();
	const latestChild = () => {
		const child = children.at(-1);
		if (!child) throw new Error("Swift helper was not spawned");
		return child;
	};

	beforeEach(() => {
		vi.useFakeTimers();
		vi.clearAllMocks();
		children = [];
		mocks.existsSync.mockReturnValue(true);
		mocks.spawn.mockImplementation(() => {
			const child = new FakeChild();
			children.push(child);
			return child;
		});
		recorder = new MacRecorder({
			serverPort: 3456,
			controlToken: "private-token",
			helperPath: "/app/AudioCapture",
		});
		recorder.on("error", error);
		recorder.on("crashed", failed);
	});
	afterEach(() => {
		recorder.stop();
		vi.useRealTimers();
	});

	it("dials the audio server on the IPv4 loopback address", () => {
		recorder.start();
		const environment = mocks.spawn.mock.calls[0][2].env;
		expect(environment.AUDIO_STREAMER_SERVER).toBe(
			"ws://127.0.0.1:3456/api/audio-input?token=private-token",
		);
	});

	it("resolves packaged and checkout helper paths without Electron", () => {
		expect(
			resolveMacRecorderPath({
				appPath: "/app",
				resourcesPath: "/resources",
				isPackaged: true,
			}),
		).toBe("/resources/AudioCapture");
		expect(resolveMacRecorderPath({ appPath: "/checkout/electron-app" })).toBe(
			"/checkout/electron-app/swift-helper/AudioCapture",
		);
		mocks.existsSync.mockImplementation(
			(candidate) => candidate === "/checkout/swift-helper/AudioCapture",
		);
		expect(resolveMacRecorderPath({ appPath: "/checkout/dist" })).toBe(
			"/checkout/swift-helper/AudioCapture",
		);
	});

	it("contains an executable launch error, redacts tokens and allows manual retry", () => {
		recorder.start();
		const child = children[0];
		expect(() =>
			child.emit(
				"error",
				Object.assign(
					new Error("spawn failed ws://localhost?token=private-token"),
					{ code: "ENOEXEC" },
				),
			),
		).not.toThrow();
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0][0]).toContain("ENOEXEC");
		expect(error.mock.calls[0][0]).not.toContain("private-token");
		expect(recorder.isRunning).toBe(false);
		vi.advanceTimersByTime(60_000);
		expect(mocks.spawn).toHaveBeenCalledOnce();
		recorder.start();
		child.emit("exit", 1, null);
		expect(recorder.isRunning).toBe(true);
	});

	it("reports a missing helper without spawning", () => {
		mocks.existsSync.mockReturnValue(false);
		expect(recorder.start()).toBe(false);
		expect(error).toHaveBeenCalledOnce();
		expect(mocks.spawn).not.toHaveBeenCalled();
	});

	it("contains synchronous launch failures such as an incompatible executable", () => {
		mocks.spawn.mockImplementationOnce(() => {
			throw new Error("spawn Unknown system error -86");
		});
		expect(recorder.start()).toBe(false);
		expect(error).toHaveBeenCalledOnce();
		expect(recorder.isRunning).toBe(false);
		vi.advanceTimersByTime(60_000);
		expect(mocks.spawn).toHaveBeenCalledOnce();
	});

	it("restarts actual crashes with bounded backoff", () => {
		recorder.start();
		for (const delay of [500, 1000, 2000, 4000, 8000]) {
			const child = latestChild();
			child.emit("spawn");
			child.emit("exit", 1, null);
			const count = children.length;
			vi.advanceTimersByTime(delay - 1);
			expect(children).toHaveLength(count);
			vi.advanceTimersByTime(1);
			expect(children).toHaveLength(count + 1);
		}
		latestChild().emit("spawn");
		latestChild().emit("exit", 1, null);
		vi.advanceTimersByTime(60_000);
		expect(children).toHaveLength(6);
		expect(failed).toHaveBeenCalledOnce();
	});

	it("ignores late startup events after stopping", () => {
		recorder.start();
		const child = children[0];
		recorder.stop();
		child.emit("spawn");
		child.emit("error", new Error("late error"));
		child.emit("exit", 0, null);
		vi.advanceTimersByTime(60_000);
		expect(error).not.toHaveBeenCalled();
		expect(children).toHaveLength(1);
	});
});
