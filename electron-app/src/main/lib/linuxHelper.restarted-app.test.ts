// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

vi.mock("node:child_process", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:child_process")>();
	const { EventEmitter } = await import("node:events");
	return {
		...actual,
		spawn: vi.fn(() =>
			Object.assign(new EventEmitter(), {
				stdout: new EventEmitter(),
				stderr: new EventEmitter(),
				kill: () => true,
			}),
		),
	};
});

type Harness = {
	startCapture(id: number, name: string): Promise<void>;
	listInputs(): Promise<{ id: number; appName: string }[]>;
	pollCaptures(): Promise<void>;
	captures: Map<string, { serial: number | null }>;
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the Linux input list", () => {
	it("keeps a captured app on its input after the app restarts", async () => {
		const running = vi.spyOn(linuxApps, "listRunningApps");
		running.mockResolvedValue([{ pid: 100, name: "Player", binary: "player" }]);
		vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as Harness;
		await helper.startCapture(100, "Player");

		running.mockResolvedValue([{ pid: 200, name: "Player", binary: "player" }]);
		const inputs = await helper.listInputs();
		manager.stop();

		expect(inputs.find((input) => input.appName === "Player")?.id).toBe(100);
	});

	it("keeps a captured AppImage on its input after it updates itself to a newly named image", async () => {
		// electron-updater and AppImageUpdate name the new image after its version,
		// and AppImageLauncher points the app's entry at it.
		const running = vi.spyOn(linuxApps, "listRunningApps");
		running.mockResolvedValue([
			{ pid: 100, name: "Tonewave", binary: "tonewave-1.0.0.appimage" },
		]);
		vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as Harness;
		await helper.startCapture(100, "Tonewave");

		running.mockResolvedValue([
			{ pid: 200, name: "Tonewave", binary: "tonewave-1.0.1.appimage" },
		]);
		const inputs = await helper.listInputs();
		manager.stop();

		expect(inputs.find((input) => input.appName === "Tonewave")?.id).toBe(100);
	});

	it("doesn't move a capture to another program of the same name when the shared one quits", async () => {
		// Ubuntu installs GNOME Terminal and Ptyxis, and both are named Terminal.
		const running = vi.spyOn(linuxApps, "listRunningApps");
		running.mockResolvedValue([
			{ pid: 100, name: "Terminal", binary: "gnome-terminal-server" },
		]);
		vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
		const graph = vi.spyOn(pipewire, "dumpAudioGraph");
		graph.mockResolvedValue({ system: null, streams: [] });
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as Harness;
		await helper.startCapture(100, "Terminal");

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
		await helper.listInputs();
		await helper.pollCaptures();
		const serial = helper.captures.get("window_100")?.serial;
		manager.stop();

		expect(serial).toBeNull();
	});

	it("doesn't move a capture to another app started by a script of the same name", async () => {
		// Every GOG game runs a start.sh, so two games share a binary.
		const running = vi.spyOn(linuxApps, "listRunningApps");
		running.mockResolvedValue([
			{ pid: 100, name: "Celeste", binary: "start.sh" },
			{ pid: 200, name: "Stardew Valley", binary: "start.sh" },
		]);
		vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as Harness;
		await helper.startCapture(100, "Celeste");

		const inputs = await helper.listInputs();
		const captured = [...helper.captures.values()].map(
			(capture) => (capture as { app?: { name: string } }).app?.name,
		);
		manager.stop();

		expect(inputs.map(({ id, appName }) => ({ id, appName }))).toEqual([
			{ id: 100, appName: "Celeste" },
			{ id: 200, appName: "Stardew Valley" },
		]);
		expect(captured).toEqual(["Celeste"]);
	});

	it("records a restarted app whose audio comes from a child process, with nothing asking for the input list", async () => {
		const running = vi.spyOn(linuxApps, "listRunningApps");
		running.mockResolvedValue([
			{ pid: 100, name: "Launcher", binary: "launcher" },
		]);
		const parentByStreamPid = new Map([
			[111, 100],
			[222, 200],
		]);
		vi.spyOn(linuxApps, "loadAncestry").mockImplementation(
			async () => (pid, ancestor) => parentByStreamPid.get(pid) === ancestor,
		);
		const gameStream = (serial: number, pid: number) => ({
			serial,
			appName: "SDL Application",
			title: "Game audio",
			pid,
			binary: "game",
		});
		const graph = vi.spyOn(pipewire, "dumpAudioGraph");
		graph.mockResolvedValue({ system: null, streams: [gameStream(5001, 111)] });
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as Harness;
		await helper.startCapture(100, "Launcher");

		running.mockResolvedValue([
			{ pid: 200, name: "Launcher", binary: "launcher" },
		]);
		graph.mockResolvedValue({ system: null, streams: [gameStream(5002, 222)] });
		await helper.pollCaptures();
		const serial = helper.captures.get("window_100")?.serial;
		manager.stop();

		expect(serial).toBe(5002);
	});

	it("doesn't look through running apps on every poll while an app is quiet", async () => {
		const running = vi.spyOn(linuxApps, "listRunningApps");
		running.mockResolvedValue([{ pid: 100, name: "Player", binary: "player" }]);
		vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as Harness;
		await helper.startCapture(100, "Player");
		running.mockClear();

		for (let poll = 0; poll < 5; poll++) await helper.pollCaptures();
		manager.stop();

		expect(running.mock.calls.length).toBeLessThanOrEqual(1);
	});

	it("still finds the app when re-added under the pid it had before restarting", async () => {
		vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
			{ pid: 200, name: "Player", binary: "player" },
		]);
		vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const errors: string[] = [];
		manager.on("error", (message) => errors.push(message));
		const helper = manager as unknown as Harness;

		await helper.startCapture(100, "Player");
		const started = [...helper.captures.keys()];
		manager.stop();

		expect(errors).toEqual([]);
		expect(started).toEqual(["window_100"]);
	});
});
