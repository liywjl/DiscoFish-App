// @vitest-environment node
import { EventEmitter, once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import {
	decodeInput,
	encodeStreamId,
	LinuxHelperManager,
	MAX_STREAM_SERIAL,
	SYSTEM_AUDIO_ID,
} from "./linuxHelper";
import * as pipewire from "./pipewire";

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

interface CaptureHarness {
	startCapture(id: number, name: string): Promise<void>;
	pollCaptures(): Promise<void>;
	spawnRecorder(capture: RecorderState, serial: number): void;
	captures: Map<string, unknown>;
}

type RecorderState = {
	label: string;
	child: unknown;
	serial: number | null;
};

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

function audioTarget(serial: number): pipewire.AudioTarget {
	return {
		serial,
		appName: "Player",
		title: "Audio",
		pid: serial,
		binary: null,
	};
}

describe("shared PipeWire poll", () => {
	it("serves every capture from one pw-dump and skips ticks while it runs", async () => {
		const helper = new LinuxHelperManager({
			serverPort: 3456,
			controlToken: "test",
		});
		const harness = helper as unknown as CaptureHarness;
		const graph = deferred<pipewire.AudioGraph>();
		const dumpGraph = vi
			.spyOn(pipewire, "dumpAudioGraph")
			.mockReturnValue(graph.promise);
		vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue([audioTarget(123)]);
		const spawned: number[] = [];
		vi.spyOn(harness, "spawnRecorder").mockImplementation((state, serial) => {
			state.child = Object.assign(new EventEmitter(), { kill: vi.fn() });
			state.serial = serial;
			spawned.push(serial);
		});

		try {
			const systemStart = harness.startCapture(SYSTEM_AUDIO_ID, "System");
			const streamStart = harness.startCapture(encodeStreamId(123), "Player");
			await vi.waitFor(() => expect(harness.captures.size).toBe(2));
			void harness.pollCaptures();
			graph.resolve({ system: audioTarget(77), streams: [audioTarget(123)] });
			await Promise.all([systemStart, streamStart]);

			expect(dumpGraph).toHaveBeenCalledTimes(1);
			expect(spawned.sort()).toEqual([123, 77].sort());
		} finally {
			helper.stop();
		}
	});
});

describe("PipeWire tools check", () => {
	it("checks again after a failed check", async () => {
		const check = vi
			.spyOn(pipewire, "checkPipeWireTools")
			.mockResolvedValue({ ok: false, missing: ["pw-record"] });
		const helper = new LinuxHelperManager({
			serverPort: 3456,
			controlToken: "test",
		});
		const errors: string[] = [];
		helper.on("error", (message) => errors.push(message));

		helper.start();
		await vi.waitFor(() => expect(errors).toHaveLength(1));
		await vi.waitFor(() => expect(helper.isRunning).toBe(false));
		helper.start();
		await vi.waitFor(() => expect(errors).toHaveLength(2));

		expect(check).toHaveBeenCalledTimes(2);
		helper.stop();
	});
});

describe("server reconnect", () => {
	it("lets the server restart a capture it ended when the helper dropped", async () => {
		vi.spyOn(pipewire, "checkPipeWireTools").mockResolvedValue({
			ok: true,
			missing: [],
		});
		const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
		await once(server, "listening");
		const registrations: string[] = [];
		server.on("connection", (socket) => {
			socket.on("message", (data) => {
				const message = JSON.parse(String(data));
				if (message.type === "register_stream") {
					registrations.push(message.streamId);
				}
			});
			socket.send(
				JSON.stringify({
					type: "start_capture",
					requestId: "start",
					source: {
						kind: "window",
						windowID: SYSTEM_AUDIO_ID,
						title: "",
						ownerPID: 0,
						ownerAppName: "System Audio",
					},
				}),
			);
		});
		const helper = new LinuxHelperManager({
			serverPort: (server.address() as AddressInfo).port,
			controlToken: "test",
		});
		vi.spyOn(
			helper as unknown as CaptureHarness,
			"pollCaptures",
		).mockResolvedValue(undefined);

		try {
			helper.start();
			await vi.waitFor(() => expect(registrations).toHaveLength(1));
			for (const client of server.clients) client.terminate();
			await vi.waitFor(() => expect(registrations).toHaveLength(2), {
				timeout: 5_000,
			});
			expect(registrations).toEqual([
				`window_${SYSTEM_AUDIO_ID}`,
				`window_${SYSTEM_AUDIO_ID}`,
			]);
		} finally {
			helper.stop();
			server.close();
		}
	}, 10_000);
});

describe("capture shutdown", () => {
	it("does not create an orphan watcher when stopped during attachment", async () => {
		vi.useFakeTimers();
		const helper = new LinuxHelperManager({
			serverPort: 3456,
			controlToken: "test",
		});
		const capture = helper as unknown as CaptureHarness;
		let finishAttach!: () => void;
		const attach = vi.spyOn(capture, "pollCaptures").mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					finishAttach = resolve;
				}),
		);
		const pending = capture.startCapture(SYSTEM_AUDIO_ID, "System Audio");
		await vi.waitFor(() => expect(attach).toHaveBeenCalled());
		helper.stop();
		finishAttach();
		await pending;
		expect(capture.captures.size).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("does not register a capture resolved after shutdown", async () => {
		vi.useFakeTimers();
		const helper = new LinuxHelperManager({
			serverPort: 3456,
			controlToken: "test",
		});
		const capture = helper as unknown as CaptureHarness;
		let finishLookup!: (inputs: pipewire.AudioTarget[]) => void;
		vi.spyOn(pipewire, "dumpAppStreams").mockImplementation(
			() =>
				new Promise((resolve) => {
					finishLookup = resolve;
				}),
		);
		const attach = vi
			.spyOn(capture, "pollCaptures")
			.mockResolvedValue(undefined);
		const pending = capture.startCapture(encodeStreamId(123), "Test app");
		helper.stop();
		finishLookup([
			{
				serial: 123,
				appName: "Test app",
				title: "Audio",
				pid: 123,
				binary: null,
			},
		]);
		await expect(pending).rejects.toThrow("stopped before it started");
		expect(capture.captures.size).toBe(0);
		expect(attach).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("input id namespacing", () => {
	it("round-trips a stream serial", () => {
		expect(decodeInput(encodeStreamId(250))).toEqual({
			kind: "stream",
			serial: 250,
		});
	});

	it("reads a bare pid as an app", () => {
		expect(decodeInput(9313)).toEqual({ kind: "app", pid: 9313 });
	});

	it("recognises system audio", () => {
		expect(decodeInput(SYSTEM_AUDIO_ID)).toEqual({ kind: "system" });
	});

	it("keeps a pid and an identical serial apart", () => {
		// Pids and serials are both small integers, so 250 is plausible as either.
		// Without the flag these would route to the same capture.
		expect(decodeInput(250)).toEqual({ kind: "app", pid: 250 });
		expect(decodeInput(encodeStreamId(250))).toEqual({
			kind: "stream",
			serial: 250,
		});
		expect(encodeStreamId(250)).not.toBe(250);
	});

	it("never lets a legal serial encode to the system id", () => {
		// 0x7FFFFFFF would collide, which is why the cap excludes it.
		expect(encodeStreamId(MAX_STREAM_SERIAL)).not.toBe(SYSTEM_AUDIO_ID);
		expect(encodeStreamId(0x7fffffff)).toBe(SYSTEM_AUDIO_ID);
	});

	it("stays inside u32 for the largest allowed serial", () => {
		const id = encodeStreamId(MAX_STREAM_SERIAL);
		expect(id).toBeGreaterThan(0);
		expect(id).toBeLessThanOrEqual(0xffffffff);
		expect(Number.isInteger(id)).toBe(true);
	});

	it("survives the round trip for boundary serials", () => {
		for (const serial of [0, 1, 57, 4242, MAX_STREAM_SERIAL]) {
			expect(decodeInput(encodeStreamId(serial))).toEqual({
				kind: "stream",
				serial,
			});
		}
	});
});
