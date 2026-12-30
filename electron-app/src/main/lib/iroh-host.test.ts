import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { IrohHost } from "./iroh-host";

const requests = vi.hoisted(
	() => [] as Array<[string, Record<string, unknown>]>,
);

const sidecar = vi.hoisted(() => ({
	hasStopped: false,
	closing: Promise.resolve(),
}));

vi.mock("discofish-iroh-transport", async () => {
	const { EventEmitter } = await import("node:events");
	class FakeIrohProcess extends EventEmitter {
		async request(command: string, fields: Record<string, unknown> = {}) {
			requests.push([command, fields]);
			if (command === "stats" && sidecar.hasStopped)
				throw new Error("sidecar stopped");
			return { ticket: "ticket", endpointId: "endpoint" };
		}
		close() {
			return sidecar.closing;
		}
	}
	return { IrohProcess: FakeIrohProcess };
});

const directories: string[] = [];
afterEach(() => {
	vi.useRealTimers();
	requests.length = 0;
	sidecar.hasStopped = false;
	sidecar.closing = Promise.resolve();
	for (const directory of directories.splice(0))
		fs.rmSync(directory, { recursive: true, force: true });
});

// Iroh peers reach the server over loopback like the host's window, so their
// sidecar dials a port of their own, where the server can tell them apart.
it("has the sidecar dial the server's port for tunnels", async () => {
	const configDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "iroh-host-"));
	directories.push(configDirectory);
	const host = new IrohHost({
		port: () => 41234,
		configDirectory,
		executable: "/fake/discofish-iroh",
	});

	await host.enable("direct");
	await host.close();

	const [, fields] = requests.find(([command]) => command === "host") ?? [];
	expect(fields?.port).toBe(41234);
});

it("shows no error once turned back on while a stopped sidecar closes", async () => {
	vi.useFakeTimers();
	const configDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "iroh-host-"));
	directories.push(configDirectory);
	const host = new IrohHost({
		port: () => 41234,
		configDirectory,
		executable: "/fake/discofish-iroh",
	});
	await host.enable("direct");
	const closing = Promise.withResolvers<void>();
	sidecar.closing = closing.promise;
	sidecar.hasStopped = true;

	await vi.advanceTimersByTimeAsync(1_000);
	expect(host.getStatus().error).toMatch(/Iroh stopped/);
	sidecar.hasStopped = false;
	await host.enable("direct");
	closing.resolve();
	await vi.advanceTimersByTimeAsync(0);

	expect(host.getStatus()).toMatchObject({ enabled: true, error: null });
	await host.close();
});
