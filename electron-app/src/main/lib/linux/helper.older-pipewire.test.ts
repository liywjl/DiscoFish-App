// @vitest-environment node
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { LinuxHelperManager } from "./helper";
import { SYSTEM_AUDIO_ID } from "./input-ids";

const originalPath = process.env.PATH;

afterEach(() => {
	process.env.PATH = originalPath;
});

const SINK_GRAPH = JSON.stringify([
	{
		id: 40,
		type: "PipeWire:Interface:Node",
		info: {
			props: {
				"media.class": "Audio/Sink",
				"node.name": "speakers",
				"object.serial": 77,
			},
		},
	},
]);

/**
 * A stand-in pw-record. Before 1.3.81 (Ubuntu 24.04, Debian 12, Fedora 41)
 * getopt refuses the unknown `--raw` and `-` already writes raw samples; from
 * 1.3.81 `-` gets a sound file unless `--raw` is given.
 */
function recorder(version: string, hasRawFlag: boolean) {
	const rawCase = hasRawFlag
		? "--raw) raw=1 ;;"
		: `--raw) echo "pw-record: unrecognized option '--raw'" >&2; exit 1 ;;`;
	return `#!/bin/sh
raw=${hasRawFlag ? 0 : 1}
echo "$@" >> "$(dirname "$0")/calls"
for arg in "$@"; do
	case "$arg" in
	--version) printf 'pw-record\\nCompiled with libpipewire ${version}\\n'; exit 0 ;;
	${rawCase}
	esac
done
[ "$raw" = 1 ] || exit 1
head -c 76800 /dev/zero
exec sleep 30
`;
}

function installPipeWireTools(pwRecord: string) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pipewire-"));
	fs.writeFileSync(
		path.join(directory, "pw-dump"),
		`#!/bin/sh\ncat <<'EOF'\n${SINK_GRAPH}\nEOF\n`,
		{ mode: 0o755 },
	);
	fs.writeFileSync(path.join(directory, "pw-record"), pwRecord, {
		mode: 0o755,
	});
	process.env.PATH = `${directory}:${originalPath}`;
	return path.join(directory, "calls");
}

async function captureSystemAudio() {
	const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
	await new Promise((resolve) => server.once("listening", resolve));
	const session = { audioFrames: 0, errors: [] as string[] };
	server.on("connection", (socket) => {
		socket.on("message", (_data, isBinary) => {
			if (isBinary) session.audioFrames += 1;
		});
		socket.send(
			JSON.stringify({
				type: "start_capture",
				requestId: "start",
				source: {
					kind: "app",
					id: SYSTEM_AUDIO_ID,
					title: "",
					appPid: 0,
					appName: "System Audio",
				},
			}),
		);
	});
	const helper = new LinuxHelperManager({
		serverPort: (server.address() as AddressInfo).port,
		controlToken: "token",
	});
	helper.on("error", (message) => session.errors.push(message));
	helper.start();
	return {
		session,
		close() {
			helper.stop();
			server.close();
		},
	};
}

describe("Linux capture across PipeWire releases", () => {
	it.each([
		["1.0.5", false],
		["0.3.65", false],
		["1.4.2", true],
	])("records system audio with pw-record %s", async (version, hasRawFlag) => {
		installPipeWireTools(recorder(version, hasRawFlag));
		const { session, close } = await captureSystemAudio();
		try {
			await expect
				.poll(() => session.audioFrames, { timeout: 4000 })
				.toBeGreaterThan(0);
		} finally {
			close();
		}
	});

	it("refuses pw-record before 0.3.52, whose --target takes a node id rather than a serial", async () => {
		const calls = installPipeWireTools(recorder("0.3.48", false));
		const { session, close } = await captureSystemAudio();
		try {
			await expect
				.poll(() => session.errors, { timeout: 4000 })
				.toContain("Capturing audio needs PipeWire 0.3.52 or newer.");
			expect(fs.readFileSync(calls, "utf8")).not.toContain("--target");
		} finally {
			close();
		}
	});
});
