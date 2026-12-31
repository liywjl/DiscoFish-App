const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const {
	assertPortAvailable,
	connectStandInHelper,
	finishSmoke,
} = require("./smoke-desktop.cjs");
const { step, captureFailure } = require("./smoke-fullscreen.cjs");
const { WebSocketServer } = require("ws");

test("bounds an unresolved fullscreen operation and identifies its stage", async () => {
	const report = {};
	await assert.rejects(
		step(report, "Fullscreen API exit", () => new Promise(() => {}), 20),
		/Fullscreen API exit timed out/,
	);
	assert.equal(report.steps[0].status, "failed");
	assert.ok(report.steps[0].finishedAt);
});

test("preserves the original stage exception", async () => {
	const original = new Error("Renderer disconnected");
	const report = {};
	await assert.rejects(
		step(report, "close display", () => {
			throw original;
		}),
		(error) => error === original,
	);
	assert.equal(report.steps[0].error, original.message);
});

test("a stalled renderer cannot block failure capture or replace the primary error", async () => {
	const report = {
		error: "original failure",
		fullscreenTrace: [{ type: "exitFullscreen:called" }],
	};
	await captureFailure(
		{
			evaluate: () => new Promise(() => {}),
			screenshot: () => new Promise(() => {}),
		},
		"/unused",
		report,
		20,
	);
	assert.equal(report.error, "original failure");
	assert.equal(report.diagnosticErrors.length, 2);
	assert.equal(report.fullscreenTrace[0].type, "exitFullscreen:called");
});

for (const host of ["0.0.0.0", "::"]) {
	test(`refuses an occupied ${host} port without disturbing its owner`, async (t) => {
		const owner = net.createServer();
		const listening = once(owner, "listening");
		owner.listen({ host, port: 0, ipv6Only: host === "::" });
		try {
			await listening;
		} catch (error) {
			if (
				host === "::" &&
				["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)
			) {
				t.skip("IPv6 is unavailable on this host");
				return;
			}
			throw error;
		}
		t.after(() => new Promise((resolve) => owner.close(resolve)));
		await assert.rejects(assertPortAvailable(owner.address().port), (error) => {
			assert.match(error.message, /must be free/);
			assert.equal(error.cause.code, "EADDRINUSE");
			return true;
		});
		assert.equal(owner.listening, true);
	});
}

function fixture(t, report) {
	const directory = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-cleanup-test-"),
	);
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const profile = path.join(directory, "profile");
	fs.mkdirSync(profile);
	let browserClosed = false;
	return {
		context: {
			child: { pid: 123 },
			browser: {
				close: async () => {
					browserClosed = true;
				},
			},
			profile,
			output: directory,
			report,
			logs: "original app diagnostics",
		},
		browserClosed: () => browserClosed,
		readReport: () =>
			JSON.parse(fs.readFileSync(path.join(directory, "report.json"), "utf8")),
	};
}
const deniedStop = async () => {
	throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
};

test("preserves the primary failure and writes evidence when process cleanup fails", async (t) => {
	const primary = new Error("App exited before opening a window");
	const testRun = fixture(t, { passed: false, error: primary.message });
	await assert.rejects(
		async () => {
			try {
				throw primary;
			} finally {
				await finishSmoke(testRun.context, deniedStop);
			}
		},
		(error) => error === primary,
	);
	const report = testRun.readReport();
	assert.equal(report.error, primary.message);
	assert.equal(report.cleanupErrors[0].code, "EPERM");
	assert.equal(report.retainedProfile, testRun.context.profile);
	assert.equal(fs.existsSync(testRun.context.profile), true);
	assert.equal(testRun.browserClosed(), true);
	assert.equal(
		fs.readFileSync(path.join(testRun.context.output, "app.log"), "utf8"),
		"original app diagnostics",
	);
});

test("cleanup failure cannot turn a successful run into a pass", async (t) => {
	const testRun = fixture(t, { passed: true });
	await assert.rejects(
		finishSmoke(testRun.context, deniedStop),
		/cleanup failed/,
	);
	assert.equal(testRun.readReport().passed, false);
});

test("successful cleanup removes the profile and saves a passing report", async (t) => {
	const testRun = fixture(t, { passed: true });
	await finishSmoke(testRun.context, async () => {});
	assert.equal(fs.existsSync(testRun.context.profile), false);
	assert.equal(testRun.browserClosed(), true);
	assert.equal(testRun.readReport().passed, true);
});

async function helperServer(closeFirstWith) {
	const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	await once(server, "listening");
	const registrations = [];
	server.on("connection", (socket) => {
		socket.on("message", (data) => {
			registrations.push(JSON.parse(data.toString()).streamId);
			if (registrations.length === 1) socket.close(closeFirstWith);
		});
	});
	return {
		server,
		registrations,
		url: `ws://127.0.0.1:${server.address().port}`,
	};
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("the stand-in helper registers again after being replaced", async (t) => {
	const { server, registrations, url } = await helperServer(4001);
	t.after(() => server.close());
	const standIn = connectStandInHelper(url);
	t.after(() => standIn.close());

	await standIn.opened;
	await pause(400);

	assert.deepEqual(registrations, ["window_424242", "window_424242"]);
});

test("the stand-in helper doesn't reconnect after any other close", async (t) => {
	const { server, registrations, url } = await helperServer(1000);
	t.after(() => server.close());
	const standIn = connectStandInHelper(url);
	t.after(() => standIn.close());

	await standIn.opened;
	await pause(400);

	assert.equal(registrations.length, 1);
});
