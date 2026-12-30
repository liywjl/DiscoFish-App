import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SourceTextModule, SyntheticModule } from "node:vm";
import * as workletMessages from "../lib/worklet-messages.mjs";

const { RPC_ERROR, RPC_READY } = workletMessages;

const source = readFileSync(new URL("./backend.mjs", import.meta.url), "utf8");

async function runBackend(loadNet) {
	const messages = [];
	const module = new SourceTextModule(source, {
		importModuleDynamically: async (specifier) => {
			const exports =
				specifier === "bare-tcp"
					? { default: loadNet() }
					: { startBridge: async () => ({ port: 12345 }) };
			const dependency = new SyntheticModule(Object.keys(exports), function () {
				for (const [key, value] of Object.entries(exports))
					this.setExport(key, value);
			});
			await dependency.link(() => {});
			await dependency.evaluate();
			return dependency;
		},
	});
	await module.link(async (specifier) => {
		const exports =
			specifier === "bare-rpc"
				? {
						default: class RPC {
							event(command) {
								return { send: (data) => messages.push({ command, data }) };
							}
						},
					}
				: workletMessages;
		return new SyntheticModule(Object.keys(exports), function () {
			for (const [key, value] of Object.entries(exports))
				this.setExport(key, value);
		});
	});
	globalThis.Bare = { argv: ["pairing-code"] };
	globalThis.BareKit = { IPC: {} };
	try {
		await module.evaluate();
		return messages;
	} finally {
		delete globalThis.Bare;
		delete globalThis.BareKit;
	}
}

test("missing native addon reports an error instead of escaping the worklet entry", async () => {
	const messages = await runBackend(() => {
		throw new Error("ADDON_NOT_FOUND: bare-tcp");
	});
	assert.deepEqual(messages, [
		{ command: RPC_ERROR, data: "ADDON_NOT_FOUND: bare-tcp" },
	]);
});

test("ready notification does not create an unanswered RPC request", async () => {
	const messages = await runBackend(() => ({}));
	assert.deepEqual(messages, [
		{ command: RPC_READY, data: JSON.stringify({ port: 12345 }) },
	]);
});
