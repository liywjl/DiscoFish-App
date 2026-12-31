import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { IrohDevProcess, resolveIrohBinary } from "./adapter.mjs";

const require = createRequire(import.meta.url);
const {
	IrohHost,
} = require("../../electron-app/dist/main/main/remote-access/iroh-host.js");
async function fixture(t) {
	const server = http.createServer((_req, res) => res.end("listener"));
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(() => new Promise((resolve) => server.close(resolve)));
	const configDirectory = await mkdtemp(
		path.join(os.tmpdir(), "iroh-migration-"),
	);
	t.after(() => rm(configDirectory, { recursive: true, force: true }));
	const client = new IrohDevProcess();
	t.after(() => client.close());
	return {
		client,
		options: {
			port: () => server.address().port,
			configDirectory,
			executable: resolveIrohBinary(path.resolve("electron-app")),
		},
	};
}
async function read(client, ticket, options = {}) {
	const local = await client.client(ticket, options);
	try {
		const response = await fetch(`http://127.0.0.1:${local.port}`, {
			headers: { connection: "close" },
			signal: AbortSignal.timeout(5000),
		});
		return await response.text();
	} finally {
		await local.close();
	}
}
test("direct host authenticates, preserves identity on restart, rotates independently and persists disable", {
	timeout: 40000,
}, async (t) => {
	const { client, options } = await fixture(t);
	let host = new IrohHost(options);
	t.after(() => host.close());
	const initial = await host.enable("direct");
	assert.equal(
		await read(client, initial.ticket, { network: "direct" }),
		"listener",
	);
	const prefix = "discofish-iroh-v2:";
	const altered = JSON.parse(
		Buffer.from(initial.ticket.slice(prefix.length), "base64url"),
	);
	altered.joinSecret = Buffer.alloc(32).toString("base64url");
	await assert.rejects(
		client.client(
			prefix + Buffer.from(JSON.stringify(altered)).toString("base64url"),
			{ network: "direct" },
		),
	);
	await host.close();
	host = new IrohHost(options);
	const restarted = await host.enable("direct");
	assert.equal(restarted.endpointId, initial.endpointId);
	assert.equal(
		await read(client, initial.ticket, { network: "direct" }),
		"listener",
	);
	const rotated = await host.reset();
	assert.notEqual(rotated.endpointId, initial.endpointId);
	await assert.rejects(client.client(initial.ticket, { network: "direct" }));
	assert.equal(
		await read(client, rotated.ticket, { network: "direct" }),
		"listener",
	);
	await host.disable();
	host.restore();
	await delay(50);
	assert.equal(host.getStatus().enabled, false);
});
test("Internet ticket carries HTTP through a forced relay", {
	skip: process.env.DISCOFISH_TEST_RELAY !== "1",
	timeout: 45000,
}, async (t) => {
	const { client, options } = await fixture(t);
	const host = new IrohHost(options);
	t.after(() => host.close());
	const status = await host.enable("internet");
	const local = await client.client(status.ticket, {
		network: "internet",
		relayOnly: true,
	});
	const response = await fetch(`http://127.0.0.1:${local.port}`, {
		headers: { connection: "close" },
		signal: AbortSignal.timeout(10000),
	});
	assert.equal(await response.text(), "listener");
	await delay(1200);
	assert.equal(host.getStatus().relayedPeers, 1);
	assert.equal(host.getStatus().directPeers, 0);
	await local.close();
});
