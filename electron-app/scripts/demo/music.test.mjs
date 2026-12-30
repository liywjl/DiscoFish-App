import assert from "node:assert/strict";
import test from "node:test";
import { renderLoop } from "./music.mjs";
import { TRACKS } from "./tracks.mjs";

for (const track of TRACKS) {
	test(`${track.name} is audible and never clips`, () => {
		const loudest = renderLoop(track).reduce(
			(peak, sample) => Math.max(peak, Math.abs(sample)),
			0,
		);
		assert.ok(loudest > 0.3, `too quiet: ${loudest}`);
		assert.ok(loudest < 1, `clips: ${loudest}`);
	});
}
