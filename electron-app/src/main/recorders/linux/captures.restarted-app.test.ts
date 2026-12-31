// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as processes from "./processes";
import {
	createCaptures,
	fakeAudioGraph,
	fakeRecorders,
	fakeRunningApps,
	serialsBeingRecorded,
	sharedStreamIds,
} from "./testing/captures";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the Linux input list", () => {
	it("keeps a captured app on its input after the app restarts", async () => {
		const running = fakeRunningApps([
			{ pid: 100, name: "Player", binary: "player" },
		]);
		fakeAudioGraph([]);
		const { captures } = createCaptures();
		await captures.start(100, "Player");

		running.mockResolvedValue([{ pid: 200, name: "Player", binary: "player" }]);
		const inputs = await captures.listInputs();
		captures.stopAll();

		expect(inputs.find((input) => input.appName === "Player")?.id).toBe(100);
	});

	it("keeps a captured AppImage on its input after it updates itself to a newly named image", async () => {
		// electron-updater and AppImageUpdate name the new image after its version,
		// and AppImageLauncher points the app's entry at it.
		const running = fakeRunningApps([
			{ pid: 100, name: "Tonewave", binary: "tonewave-1.0.0.appimage" },
		]);
		fakeAudioGraph([]);
		const { captures } = createCaptures();
		await captures.start(100, "Tonewave");

		running.mockResolvedValue([
			{ pid: 200, name: "Tonewave", binary: "tonewave-1.0.1.appimage" },
		]);
		const inputs = await captures.listInputs();
		captures.stopAll();

		expect(inputs.find((input) => input.appName === "Tonewave")?.id).toBe(100);
	});

	it("doesn't move a capture to another program of the same name when the shared one quits", async () => {
		// Ubuntu installs GNOME Terminal and Ptyxis, and both are named Terminal.
		const running = fakeRunningApps([
			{ pid: 100, name: "Terminal", binary: "gnome-terminal-server" },
		]);
		const recorders = fakeRecorders();
		const graph = fakeAudioGraph([]);
		const { captures } = createCaptures();
		await captures.start(100, "Terminal");

		running.mockResolvedValue([
			{ pid: 200, name: "Terminal", binary: "ptyxis" },
		]);
		graph.mockResolvedValue({
			system: null,
			streams: [
				{
					serial: 61,
					appName: "Ptyxis",
					title: "Bell",
					pid: 200,
					binary: "ptyxis",
				},
			],
		});
		await captures.listInputs();
		await captures.lookForStreams();
		const recorded = serialsBeingRecorded(recorders);
		captures.stopAll();

		expect(recorded).toEqual([]);
	});

	it("doesn't move a capture to another app started by a script of the same name", async () => {
		// Every GOG game runs a start.sh, so two games share a binary.
		fakeRunningApps([
			{ pid: 100, name: "Celeste", binary: "start.sh" },
			{ pid: 200, name: "Stardew Valley", binary: "start.sh" },
		]);
		fakeAudioGraph([]);
		const { captures } = createCaptures();
		await captures.start(100, "Celeste");

		const inputs = await captures.listInputs();
		captures.stopAll();

		expect(inputs.map(({ id, appName }) => ({ id, appName }))).toEqual([
			{ id: 100, appName: "Celeste" },
			{ id: 200, appName: "Stardew Valley" },
		]);
	});

	it("records a restarted app whose audio comes from a child process, with nothing asking for the input list", async () => {
		const running = fakeRunningApps([
			{ pid: 100, name: "Launcher", binary: "launcher" },
		]);
		const parentByStreamPid = new Map([
			[111, 100],
			[222, 200],
		]);
		vi.spyOn(processes, "loadAncestry").mockImplementation(
			async () => (pid, ancestor) => parentByStreamPid.get(pid) === ancestor,
		);
		const gameStream = (serial: number, pid: number) => ({
			serial,
			appName: "SDL Application",
			title: "Game audio",
			pid,
			binary: "game",
		});
		const recorders = fakeRecorders();
		const graph = fakeAudioGraph([gameStream(5001, 111)]);
		const { captures } = createCaptures();
		await captures.start(100, "Launcher");

		running.mockResolvedValue([
			{ pid: 200, name: "Launcher", binary: "launcher" },
		]);
		graph.mockResolvedValue({ system: null, streams: [gameStream(5002, 222)] });
		await captures.lookForStreams();
		const recorded = serialsBeingRecorded(recorders);
		captures.stopAll();

		expect(recorded).toEqual([5002]);
	});

	it("doesn't look through running apps on every poll while an app is quiet", async () => {
		const running = fakeRunningApps([
			{ pid: 100, name: "Player", binary: "player" },
		]);
		fakeAudioGraph([]);
		const { captures } = createCaptures();
		await captures.start(100, "Player");
		running.mockClear();

		for (let poll = 0; poll < 5; poll++) await captures.lookForStreams();
		captures.stopAll();

		expect(running.mock.calls.length).toBeLessThanOrEqual(1);
	});

	it("still finds the app when re-added under the pid it had before restarting", async () => {
		fakeRunningApps([{ pid: 200, name: "Player", binary: "player" }]);
		fakeAudioGraph([]);
		const { captures, events, errors } = createCaptures();

		await captures.start(100, "Player");
		const started = sharedStreamIds(events);
		captures.stopAll();

		expect(errors).toEqual([]);
		expect(started).toEqual(["app_100"]);
	});
});
