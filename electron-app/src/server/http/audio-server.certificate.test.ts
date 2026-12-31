// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { describe, expect, it, vi } from "vitest";
import { createAudioServer } from "../audio-server";

const TOKEN = "k".repeat(64);

function certificateFingerprint(port: number) {
	return new Promise<string>((resolve, reject) => {
		const socket = tls.connect(
			{ port, host: "127.0.0.1", rejectUnauthorized: false },
			() => {
				resolve(socket.getPeerCertificate().fingerprint256);
				socket.destroy();
			},
		);
		socket.on("error", reject);
	});
}

async function fingerprintOfHost(certificateFile: string) {
	const server = createAudioServer({
		port: 0,
		listenHost: "127.0.0.1",
		controlToken: TOKEN,
		certificateFile,
	});
	await server.ready;
	const fingerprint = await vi.waitFor(
		() => certificateFingerprint(server.state.port),
		{ timeout: 10000, interval: 100 },
	);
	await server.close();
	return fingerprint;
}

describe("the https rescue certificate", () => {
	it("stays the same across host restarts, so accepted warnings keep working", async () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-cert-"));
		const certificateFile = path.join(directory, "certificate.json");

		const first = await fingerprintOfHost(certificateFile);
		const second = await fingerprintOfHost(certificateFile);

		expect(second).toBe(first);
		if (process.platform !== "win32") {
			expect(fs.statSync(certificateFile).mode & 0o077).toBe(0);
		}
	}, 30000);

	it("replaces an unreadable certificate file", async () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-cert-"));
		const certificateFile = path.join(directory, "certificate.json");
		fs.writeFileSync(certificateFile, "not json");

		await expect(fingerprintOfHost(certificateFile)).resolves.toMatch(/:/);
	}, 30000);
});
