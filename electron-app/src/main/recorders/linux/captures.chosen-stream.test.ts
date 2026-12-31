// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { encodeStreamId } from "./input-ids";
import * as pipewire from "./pipewire";
import {
	audioStream,
	createCaptures,
	fakeAudioGraph,
	fakeRecorders,
	fakeRunningApps,
	serialsOf,
} from "./testing/captures";

afterEach(() => {
	vi.restoreAllMocks();
});

it("doesn't record a stream the user chose separately a second time through its app's row", async () => {
	// Two windows of one player: the user adds the first window's stream, then
	// the app's row for the rest. Recording the chosen stream again would mix it
	// with itself a few milliseconds apart and leave the other window unheard.
	const firstWindow = audioStream(40, { pid: 100, binary: "player" });
	const secondWindow = audioStream(186, { pid: 200, binary: "player" });
	const recorders = fakeRecorders();
	fakeAudioGraph([firstWindow, secondWindow]);
	fakeRunningApps([{ name: "Player", binary: "player", pid: 100 }]);
	vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue([
		firstWindow,
		secondWindow,
	]);
	const { captures } = createCaptures();

	await captures.start(encodeStreamId(firstWindow.serial), "Player");
	await captures.start(100, "Player");
	captures.stopAll();

	expect(serialsOf(recorders)).toEqual([
		firstWindow.serial,
		secondWindow.serial,
	]);
});
