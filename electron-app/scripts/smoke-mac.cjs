// Run against the actual bundle, with production fuses left enabled. CDP
// drives only the renderer; Playwright's Electron launcher needs Node inspect.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { WebSocketServer } = require("ws");
const { quietLaunchArgs } = require("./smoke-launch.cjs");

const sleep = (milliseconds) =>
	new Promise((resolve) => setTimeout(resolve, milliseconds));

function devToolsEndpoint(logs, profile) {
	const logged = logs.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
	if (logged) return logged;
	const portFile = path.join(profile, "DevToolsActivePort");
	if (!fs.existsSync(portFile)) return undefined;
	const [port, route] = fs.readFileSync(portFile, "utf8").trim().split("\n");
	if (port && route) return `ws://127.0.0.1:${port}${route}`;
	return undefined;
}

async function waitForDevTools(child, profile, logs) {
	for (let i = 0; i < 240; i++) {
		const endpoint = devToolsEndpoint(logs(), profile);
		if (endpoint) return endpoint;
		assert.equal(child.exitCode, null, `App exited: ${logs()}`);
		await sleep(250);
	}
	assert.fail(`No renderer debugging endpoint: ${logs()}`);
}

async function waitForHostPage(context) {
	for (let i = 0; i < 100; i++) {
		const page = context
			.pages()
			.find((p) => p.url().startsWith("http://127.0.0.1:3456/"));
		if (page) return page;
		await sleep(100);
	}
	assert.fail("Host window did not load");
}

async function checkP2P(page) {
	const statuses = await page.evaluate(async () => {
		const results = [];
		for (const enabled of [true, false]) {
			const response = await fetch("/api/host/p2p", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"x-control-token": window.audioStreamer.controlToken,
				},
				body: JSON.stringify({ enabled }),
				signal: AbortSignal.timeout(30_000),
			});
			results.push(response.status);
		}
		return results;
	});
	assert.deepEqual(statuses, [200, 200], "Packaged native P2P enable/disable");
	console.log("PASS: packaged native P2P hosting starts and stops");
}

async function main() {
	const app = path.resolve(
		process.argv[2] || "out/DiscoFish-darwin-x64/DiscoFish.app",
	);
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-smoke-"));
	// Installation is tested manually; this profile exercises packaged startup.
	fs.writeFileSync(path.join(profile, "install-location-prompt-shown"), "");
	let child, helper, browser, wss;
	let logs = "";
	const stopApp = () => {
		if (!child?.pid) return;
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	};
	const timeout = setTimeout(() => {
		console.error("Packaged smoke test timed out");
		stopApp();
		helper?.kill("SIGKILL");
		process.exit(1);
	}, 90_000);
	try {
		// Fail if another app already owns the server, rather than testing it.
		const existing = await fetch("http://127.0.0.1:3456", {
			signal: AbortSignal.timeout(1000),
		}).catch(() => null);
		assert.equal(existing, null, "Quit the existing DiscoFish before testing");
		child = spawn(
			path.join(app, "Contents/MacOS/DiscoFish"),
			[
				"--remote-debugging-port=0",
				`--user-data-dir=${profile}`,
				...quietLaunchArgs(),
			],
			// Own a process group so teardown also stops any capture helpers
			// started by the app while the host UI is being exercised.
			{ stdio: ["ignore", "pipe", "pipe"], detached: true },
		);
		child.on("error", (error) => {
			logs += error.message;
		});
		child.stdout.on("data", (data) => {
			logs += data.toString();
		});
		child.stderr.on("data", (data) => {
			logs += data.toString();
		});
		const endpoint = await waitForDevTools(child, profile, () => logs);
		browser = await chromium.connectOverCDP(endpoint);
		const page = await waitForHostPage(browser.contexts()[0]);
		await page.waitForLoadState("load");
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message));
		await page.addLocatorHandler(
			page.getByRole("button", { name: "Close Mac setup" }),
			async (close) => close.click(),
		);
		await page.goto("http://127.0.0.1:3456/host/advanced");
		await page.getByTestId("add-channel-button").waitFor();
		const authenticated = await page.evaluate(async () => {
			const response = await fetch("/api/host/info", {
				headers: {
					"x-control-token": window.audioStreamer?.controlToken || "",
				},
			});
			return response.status;
		});
		assert.equal(
			authenticated,
			200,
			"Packaged preload must authenticate the host",
		);
		assert.equal(
			(await fetch("http://127.0.0.1:3456/api/host/info")).status,
			403,
		);
		await page.getByTestId("add-channel-button").click();
		await page.getByTestId("channel-card").first().waitFor();
		await page
			.getByTestId("channel-name-input")
			.first()
			.fill("Intel smoke test");
		await page.getByTestId("channel-name-input").first().blur();
		assert.equal(
			await page.getByTestId("channel-name-input").first().inputValue(),
			"Intel smoke test",
		);
		assert.deepEqual(errors, []);
		await page.screenshot({
			path: path.join(path.dirname(app), "smoke-host.png"),
		});
		console.log(
			"PASS: packaged renderer, preload authentication, API gate, channel creation and rename",
		);
		if (process.env.DISCOFISH_SMOKE_P2P === "1") await checkP2P(page);

		// Prove the shipped helper actually executes and speaks its protocol.
		// No Screen Recording access is required for this handshake.
		wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
		await once(wss, "listening");
		const config = new Promise((resolve, reject) => {
			wss.once("connection", (socket) =>
				socket.once("message", (data) => {
					try {
						resolve(JSON.parse(data.toString()));
					} catch (error) {
						reject(error);
					}
				}),
			);
		});
		helper = spawn(path.join(app, "Contents/Resources/AudioCapture"), [], {
			env: {
				...process.env,
				AUDIO_STREAMER_SERVER: `ws://127.0.0.1:${wss.address().port}/api/audio-input`,
			},
			stdio: "ignore",
		});
		const failed = new Promise((_, reject) => {
			helper.once("error", reject);
			helper.once("exit", (code) =>
				reject(new Error(`Helper exited: ${code}`)),
			);
		});
		assert.deepEqual(await Promise.race([config, failed]), {
			type: "config",
			sampleRate: 48000,
			channels: 2,
			format: "float32",
		});
		console.log(
			"PASS: packaged native audio helper launches and completes WebSocket handshake",
		);
	} finally {
		clearTimeout(timeout);
		helper?.kill("SIGKILL");
		for (const socket of wss?.clients || []) socket.terminate();
		wss?.close();
		await browser?.close();
		if (child && child.exitCode === null) {
			const exited = once(child, "exit");
			stopApp();
			await exited;
		} else stopApp();
		fs.rmSync(profile, { recursive: true, force: true });
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
