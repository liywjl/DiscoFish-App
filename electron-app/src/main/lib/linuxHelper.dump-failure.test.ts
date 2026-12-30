// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { encodeStreamId, LinuxHelperManager } from "./linuxHelper";

type HelperInternals = {
	captures: Map<string, { child: { pid: number } | null }>;
	startCapture(id: number, name: string): Promise<void>;
	pollCaptures(): Promise<void>;
};

const originalPath = process.env.PATH;

afterEach(() => {
	process.env.PATH = originalPath;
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
	fs.writeFileSync(
		path.join(directory, "pw-record"),
		"#!/bin/sh\nexec sleep 30\n",
		{ mode: 0o755 },
	);
	process.env.PATH = `${directory}:${originalPath}`;
	return {
		failDump: () => fs.writeFileSync(failFlag, ""),
		recoverDump: () => fs.rmSync(failFlag),
	};
}

describe("LinuxHelperManager when pw-dump fails", () => {
	async function pollWithFailingDumps(polls: number) {
		const pipewire = installFakePipeWire();
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const errors: string[] = [];
		manager.on("error", (message) => errors.push(message));
		const helper = manager as unknown as HelperInternals;
		pipewire.failDump();
		for (let poll = 0; poll < polls; poll++) await helper.pollCaptures();
		return { errors, manager };
	}

	it("says so once when PipeWire stays unreachable", async () => {
		const { errors, manager } = await pollWithFailingDumps(20);
		manager.stop();

		expect(errors).toEqual([expect.stringContaining("PipeWire")]);
	});

	it("stays quiet through a brief PipeWire restart", async () => {
		const { errors, manager } = await pollWithFailingDumps(2);
		manager.stop();

		expect(errors).toEqual([]);
	});

	it("keeps hosting through an outage once PipeWire has answered", async () => {
		const pipewire = installFakePipeWire();
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const errors: string[] = [];
		manager.on("error", (message) => errors.push(message));
		const helper = manager as unknown as HelperInternals;
		await helper.pollCaptures();

		pipewire.failDump();
		for (let poll = 0; poll < 20; poll++) await helper.pollCaptures();
		manager.stop();

		expect(errors).toEqual([]);
	});

	it("keeps a tab capture and its recorder through one failed dump", async () => {
		const pipewire = installFakePipeWire();
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as HelperInternals;
		const streamId = `window_${encodeStreamId(77)}`;

		await helper.startCapture(encodeStreamId(77), "Tab");
		const recorder = helper.captures.get(streamId)?.child;
		pipewire.failDump();
		await helper.pollCaptures();
		pipewire.recoverDump();
		await helper.pollCaptures();
		const survivor = helper.captures.get(streamId)?.child;
		manager.stop();

		expect(recorder).toBeTruthy();
		expect(survivor).toBe(recorder);
	});
});
