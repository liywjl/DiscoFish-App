// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeStreamId } from "./input-ids";
import {
	createCaptures,
	fakeRecorders,
	serialsBeingRecorded,
	serialsOf,
} from "./testing/captures";

const originalPath = process.env.PATH;

afterEach(() => {
	process.env.PATH = originalPath;
	vi.restoreAllMocks();
});

function installFakePipeWire() {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pipewire-"));
	const failFlag = path.join(directory, "fail");
	const graph = path.join(directory, "graph.json");
	const props = { "media.class": "Stream/Output/Audio", "object.serial": 77 };
	fs.writeFileSync(
		graph,
		JSON.stringify([{ type: "PipeWire:Interface:Node", info: { props } }]),
	);
	fs.writeFileSync(
		path.join(directory, "pw-dump"),
		`#!/bin/sh\n[ -e "${failFlag}" ] && exit 1\ncat "${graph}"\n`,
		{ mode: 0o755 },
	);
	process.env.PATH = `${directory}:${originalPath}`;
	return {
		failDump: () => fs.writeFileSync(failFlag, ""),
		recoverDump: () => fs.rmSync(failFlag),
	};
}

describe("Linux captures when pw-dump fails", () => {
	async function lookWithFailingDumps(looks: number) {
		const pipewire = installFakePipeWire();
		const { captures, errors } = createCaptures();
		pipewire.failDump();
		for (let look = 0; look < looks; look++) await captures.lookForStreams();
		return errors;
	}

	it("says so once when PipeWire stays unreachable", async () => {
		const errors = await lookWithFailingDumps(20);

		expect(errors).toEqual([expect.stringContaining("PipeWire")]);
	});

	it("stays quiet through a brief PipeWire restart", async () => {
		const errors = await lookWithFailingDumps(2);

		expect(errors).toEqual([]);
	});

	it("keeps hosting through an outage once PipeWire has answered", async () => {
		const pipewire = installFakePipeWire();
		const { captures, errors } = createCaptures();
		await captures.lookForStreams();

		pipewire.failDump();
		for (let look = 0; look < 20; look++) await captures.lookForStreams();

		expect(errors).toEqual([]);
	});

	it("keeps a tab capture and its recorder through one failed dump", async () => {
		const pipewire = installFakePipeWire();
		const recorders = fakeRecorders();
		const { captures } = createCaptures();

		await captures.start(encodeStreamId(77), "Tab");
		pipewire.failDump();
		await captures.lookForStreams();
		pipewire.recoverDump();
		await captures.lookForStreams();
		const stillRecorded = serialsBeingRecorded(recorders);
		captures.stopAll();

		expect(stillRecorded).toEqual([77]);
		expect(serialsOf(recorders)).toEqual([77]);
	});
});
