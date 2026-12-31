const assert = require("node:assert/strict");
const { Buffer } = require("node:buffer");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { performance } = require("node:perf_hooks");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { extractFile } = require("@electron/asar");
const WebSocket = require("ws");
const { WebSocketServer } = WebSocket;
const {
	step,
	traceFullscreen,
	captureFailure,
} = require("./smoke-fullscreen.cjs");
const { quietLaunchArgs } = require("./smoke-launch.cjs");

const APP_FRAME_KIND = 1;

const origin = "http://127.0.0.1:3456";
const delay = (milliseconds) =>
	new Promise((resolve) => setTimeout(resolve, milliseconds));

function executablePath(artifact) {
	const location = path.resolve(artifact);
	if (fs.statSync(location).isFile()) return location;
	if (process.platform === "darwin") {
		return path.join(location, "Contents", "MacOS", "DiscoFish");
	}
	const name = process.platform === "win32" ? "DiscoFish.exe" : "DiscoFish";
	return path.join(location, name);
}

function resourcesPath(executable) {
	if (process.platform === "darwin")
		return path.resolve(path.dirname(executable), "..", "Resources");
	return path.join(path.dirname(executable), "resources");
}

function packagedVersion(executable) {
	const resources = resourcesPath(executable);
	const archive = path.join(resources, "app.asar");
	const manifest = fs.existsSync(archive)
		? extractFile(archive, "package.json")
		: fs.readFileSync(path.join(resources, "app", "package.json"));
	return JSON.parse(manifest.toString()).version;
}

async function assertPortAvailable(port = 3456) {
	for (const host of ["0.0.0.0", "::"]) {
		const server = net.createServer();
		try {
			await new Promise((resolve, reject) => {
				server.once("error", reject);
				server.listen({ port, host, ipv6Only: host === "::" }, () =>
					server.close((error) => (error ? reject(error) : resolve())),
				);
			});
		} catch (error) {
			if (
				host === "::" &&
				["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)
			)
				continue;
			throw new Error(
				`Port ${port} must be free on ${host} before testing the packaged app`,
				{ cause: error },
			);
		}
	}
}

async function waitForEndpoint(child, profile, getLogs) {
	for (let attempt = 0; attempt < 240; attempt++) {
		assert.equal(child.exitCode, null, `App exited: ${getLogs()}`);
		assert.equal(child.signalCode, null, `App terminated: ${getLogs()}`);
		const endpoint = getLogs().match(
			/DevTools listening on (ws:\/\/[^\s]+)/,
		)?.[1];
		if (endpoint) return endpoint;
		const portFile = path.join(profile, "DevToolsActivePort");
		if (fs.existsSync(portFile)) {
			const [port, route] = fs
				.readFileSync(portFile, "utf8")
				.trim()
				.split("\n");
			if (port && route) return `ws://127.0.0.1:${port}${route}`;
		}
		await delay(250);
	}
	throw new Error(`No packaged renderer debugging endpoint: ${getLogs()}`);
}

async function hostPage(browser) {
	for (let attempt = 0; attempt < 100; attempt++) {
		const page = browser
			.contexts()[0]
			.pages()
			.find((candidate) => candidate.url().startsWith(origin));
		if (page) return page;
		await delay(100);
	}
	throw new Error("The packaged host window did not load");
}

async function stopApp(child) {
	if (!child?.pid) return;
	if (process.platform === "win32") {
		if (child.exitCode !== null || child.signalCode !== null) return;
		await new Promise((resolve, reject) => {
			const kill = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
				stdio: "ignore",
			});
			kill.once("error", reject);
			kill.once("exit", resolve);
		});
		return;
	}
	const signalGroup = (signal) => {
		try {
			process.kill(-child.pid, signal);
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	};
	signalGroup("SIGTERM");
	await delay(1000);
	// A capture helper can outlive the Electron parent, so clean our entire group.
	signalGroup("SIGKILL");
}

async function finishSmoke(
	{ child, browser, profile, output, report, logs },
	stop = stopApp,
) {
	const hadPrimaryError = Boolean(report.error);
	const cleanupErrors = [];
	let stopped = false;
	try {
		await stop(child);
		stopped = true;
	} catch (error) {
		cleanupErrors.push({
			step: "stop app",
			message: error.message,
			code: error.code,
		});
		report.retainedProfile = profile;
		report.processId = child?.pid;
	}
	try {
		await browser?.close();
	} catch (error) {
		cleanupErrors.push({ step: "close browser", message: error.message });
	}
	if (stopped) {
		try {
			fs.rmSync(profile, {
				recursive: true,
				force: true,
				maxRetries: 5,
				retryDelay: 200,
			});
		} catch (error) {
			cleanupErrors.push({ step: "remove profile", message: error.message });
			report.retainedProfile = profile;
		}
	}
	if (cleanupErrors.length) {
		report.cleanupErrors = cleanupErrors;
		report.passed = false;
		report.error ??= "Packaged smoke cleanup failed";
	}
	fs.writeFileSync(path.join(output, "app.log"), logs);
	fs.writeFileSync(
		path.join(output, "report.json"),
		JSON.stringify(report, null, 2),
	);
	if (cleanupErrors.length && !hadPrimaryError)
		throw new AggregateError(
			cleanupErrors.map(
				(error) => new Error(`${error.step}: ${error.message}`),
			),
			"Packaged smoke cleanup failed",
		);
}

const HELPER_REPLACED_CLOSE_CODE = 4001;
const HELPER_RECONNECT_DELAY_MS = 100;
const HELPER_ANSWER_TIMEOUT_MS = 15_000;

// The host keeps only the newest helper, and on Windows the page's own capture
// connects again on every load. The stand-in has to outlast that to keep its audio
// going, or the check waits for "Playing" for ever.
function connectStandInHelper(url) {
	let helper;
	let isClosed = false;
	const register = () =>
		helper.send(
			JSON.stringify({
				type: "register_stream",
				streamId: "app_424242",
				appPid: 424242,
				appName: "Synthetic test tone",
			}),
		);
	const answerCaptureStart = (data) => {
		const request = JSON.parse(data.toString());
		if (request.type !== "start_capture") return;
		helper.send(
			JSON.stringify({
				requestId: request.requestId,
				streamId: "app_424242",
			}),
		);
	};
	const opened = new Promise((resolve) => {
		const connect = () => {
			helper = new WebSocket(url);
			helper.on("error", () => {});
			helper.on("message", answerCaptureStart);
			helper.on("open", () => {
				register();
				resolve();
			});
			helper.on("close", (code) => {
				const wasReplaced = code === HELPER_REPLACED_CLOSE_CODE;
				if (wasReplaced && !isClosed)
					setTimeout(connect, HELPER_RECONNECT_DELAY_MS);
			});
		};
		connect();
	});
	return {
		opened,
		send(packet) {
			if (helper.readyState === WebSocket.OPEN) helper.send(packet);
		},
		close() {
			isClosed = true;
			helper.terminate();
		},
	};
}

async function withSyntheticAudio(page, verify) {
	const token = await page.evaluate(() => window.audioStreamer.controlToken);
	const standIn = connectStandInHelper(
		`${origin.replace("http", "ws")}/api/audio-input?token=${token}`,
	);
	let timer;
	try {
		await standIn.opened;
		await page.waitForFunction(async () => {
			const response = await fetch("/api/host/streams", {
				headers: { "x-control-token": window.audioStreamer.controlToken },
			});
			const state = await response.json();
			return state.streams.some((stream) => stream.id === "app_424242");
		});
		await page.evaluate(async () => {
			const headers = {
				"x-control-token": window.audioStreamer.controlToken,
				"content-type": "application/json",
			};
			const response = await fetch("/api/host/channels", { headers });
			const { channels } = await response.json();
			for (const channel of channels) {
				const started = await fetch("/api/host/start-capture", {
					method: "POST",
					headers,
					body: JSON.stringify({
						channelId: channel.id,
						source: {
							kind: "app",
							id: 424242,
							appPid: 424242,
							appName: "Synthetic",
							title: "test tone",
						},
					}),
				});
				if (!started.ok) throw new Error("Synthetic channel setup failed");
			}
		});
		const packet = Buffer.alloc(8 + 960 * 2 * 4);
		packet.writeUInt32LE(APP_FRAME_KIND, 0);
		packet.writeUInt32LE(424242, 4);
		for (let frame = 0; frame < 960; frame++) {
			const sample = 0.05 * Math.sin((2 * Math.PI * 500 * frame) / 48000);
			packet.writeFloatLE(sample, 8 + frame * 8);
			packet.writeFloatLE(sample, 12 + frame * 8);
		}
		let nextPacketAt = performance.now();
		const feed = () => {
			standIn.send(packet);
			nextPacketAt += 20;
			timer = setTimeout(feed, Math.max(0, nextPacketAt - performance.now()));
		};
		feed();
		await verify();
	} finally {
		clearTimeout(timer);
		standIn.close();
	}
}

async function verifyIroh(page, output, report) {
	const unauthorized = await fetch(`${origin}/api/host/iroh`);
	assert.equal(unauthorized.status, 403, "Iroh ticket requires host authority");
	await page.goto(`${origin}/host`);
	await page.getByTestId("listen-tab-app").click();
	await page.getByTestId("iroh-panel").locator("summary").click();
	await page.getByRole("button", { name: "Enable Iroh", exact: true }).click();
	await page.getByTestId("copy-iroh-ticket").waitFor();
	await page.screenshot({
		path: path.join(output, "iroh-desktop.png"),
		fullPage: true,
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByTestId("iroh-panel").scrollIntoViewIfNeeded();
	await page.screenshot({
		path: path.join(output, "iroh-phone-layout.png"),
		fullPage: true,
	});
	await page
		.getByRole("button", { name: "Turn off Iroh", exact: true })
		.click();
	await page
		.getByRole("button", { name: "Enable Iroh", exact: true })
		.waitFor();
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`${origin}/host/advanced`);
	await page.getByTestId("add-channel-button").waitFor();
	report.checks.push(
		"packaged Iroh UI enables and disables bundled transport",
		"Iroh ticket authorization",
	);
}

async function verifyP2P(page, report) {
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
	report.checks.push("packaged native P2P hosting starts and stops");
}

function nextJsonMessage(socket, signal) {
	return once(socket, "message", { signal }).then(([data]) =>
		JSON.parse(data.toString()),
	);
}

// Reading the permission shows no prompt and needs no Screen Recording access.
async function verifyMacHelper(executable, report) {
	const signal = AbortSignal.timeout(HELPER_ANSWER_TIMEOUT_MS);
	const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
	await once(server, "listening");
	const helper = spawn(
		path.join(resourcesPath(executable), "AudioCapture"),
		[],
		{
			env: {
				...process.env,
				AUDIO_STREAMER_SERVER: `ws://127.0.0.1:${server.address().port}/api/audio-input`,
			},
			stdio: "ignore",
		},
	);
	try {
		const [socket] = await once(server, "connection", { signal });
		const answered = nextJsonMessage(socket, signal);
		socket.send(
			JSON.stringify({ type: "permission_status", requestId: "smoke" }),
		);
		const answer = await answered;
		assert.equal(answer.type, "answer");
		assert.equal(answer.requestId, "smoke");
		assert.match(answer.recording, /^(granted|missing)$/);
	} finally {
		helper.kill("SIGKILL");
		for (const socket of server.clients) socket.terminate();
		server.close();
	}
	report.checks.push("packaged audio recorder answers the host");
}

async function verifyUi(page, output, report) {
	page.setDefaultTimeout(15_000);
	const errors = [];
	report.audioLog = [];
	page.on("console", (message) => {
		if (message.text().startsWith("[useAudioPlayer]"))
			report.audioLog.push(message.text());
	});
	page.on("pageerror", (error) => errors.push(error.message));
	await page.addLocatorHandler(
		page.getByRole("button", { name: "Close Mac setup" }),
		async (close) => close.click(),
	);
	await page.waitForLoadState("load");
	await page.goto(`${origin}/host/advanced`);
	await page.getByTestId("add-channel-button").waitFor();
	const authenticatedStatus = await page.evaluate(async () => {
		const response = await fetch("/api/host/info", {
			headers: {
				"x-control-token": window.audioStreamer?.controlToken || "",
			},
		});
		return response.status;
	});
	assert.equal(authenticatedStatus, 200, "Packaged preload authenticates host");
	if (process.env.DISCOFISH_SMOKE_IROH === "1")
		await verifyIroh(page, output, report);
	if (process.env.DISCOFISH_SMOKE_P2P === "1") await verifyP2P(page, report);
	const metadata = await page.evaluate(async () => {
		const response = await fetch("/api/host/app-meta", {
			headers: { "x-control-token": window.audioStreamer.controlToken },
		});
		return response.json();
	});
	assert.equal(
		metadata.version,
		report.version,
		"App metadata matches the packaged manifest",
	);
	assert.equal(
		(
			await fetch(`${origin}/api/host/info`, {
				signal: AbortSignal.timeout(5000),
			})
		).status,
		403,
		"An unauthenticated process cannot control the host",
	);
	const previousChannelCount = await page.getByTestId("channel-card").count();
	await page.getByTestId("add-channel-button").click();
	await page.waitForFunction(
		(previousCount) =>
			document.querySelectorAll('[data-testid="channel-card"]').length ===
			previousCount + 1,
		previousChannelCount,
	);
	const card = page.getByTestId("channel-card").last();
	await card.waitFor();
	const name = card.getByTestId("channel-name-input");
	await name.fill("Packaged smoke channel");
	await name.blur();
	assert.equal(await name.inputValue(), "Packaged smoke channel");
	await card
		.getByRole("button", { name: /^Colour for Packaged smoke channel:/ })
		.click();
	const picker = page.getByRole("dialog", { name: "Channel colour" });
	await picker.getByRole("button", { name: "Pink", exact: true }).click();
	await page.waitForFunction(async () => {
		const response = await fetch("/api/host/channels", {
			headers: { "x-control-token": window.audioStreamer.controlToken },
		});
		const state = await response.json();
		return state.channels.some(
			(channel) =>
				channel.name === "Packaged smoke channel" && channel.theme === "sunset",
		);
	});
	report.checks.push(
		"host rendering",
		"preload authentication",
		"host API gate",
		"packaged version",
		"channel editing",
	);

	const listener = await fetch(origin, { signal: AbortSignal.timeout(5000) });
	assert.equal(listener.status, 200, "Packaged listener HTML is served");
	await withSyntheticAudio(page, async () => {
		await page.reload();
		await page
			.getByTestId("channel-card")
			.last()
			.locator('[data-tooltip-content="Synthetic - test tone"]')
			.waitFor();
		await page.screenshot({ path: path.join(output, "host.png") });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(origin);
		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Packaged smoke channel" })
			.click();
		await page.getByText("Playing", { exact: true }).waitFor();
		await page.screenshot({ path: path.join(output, "listener.png") });
		await traceFullscreen(page, report);
		await page.getByTestId("show-channel-colour").click();
		const display = page.getByRole("dialog", {
			name: "Channel theme display",
		});
		await display.waitFor();
		assert.equal(
			await display.evaluate(
				(element) => window.getComputedStyle(element).backgroundColor,
			),
			"rgb(255, 57, 200)",
			"Listener receives the edited channel colour with animated themes off by default",
		);
		await page.screenshot({ path: path.join(output, "listener-colour.png") });
		await step(report, "mobile to desktop layout", async () => {
			if (report.scenario === "fullscreen-resize-stress") {
				// Preserve the run-06 resize-during-fullscreen sequence as a separate check.
				await page.setViewportSize({ width: 1280, height: 800 });
				await display
					.getByRole("button", { name: "Exit theme display" })
					.click();
			} else {
				await delay(1800);
				await display
					.getByRole("button", { name: "Exit theme display" })
					.click();
				await page.waitForFunction(() => !document.fullscreenElement, null, {
					polling: 50,
					timeout: 10_000,
				});
				await delay(1800);
				await page.setViewportSize({ width: 1280, height: 800 });
			}
		});
		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Channel 1" })
			.click();
		await page.getByTestId("show-channel-colour").click();
		await display
			.getByRole("heading", { name: "Channel 1", exact: true })
			.waitFor();
		await display.getByText(/^Playing(?: · fine-tuning sync)?$/).waitFor();
		await page.screenshot({
			path: path.join(output, "listener-colour-desktop.png"),
		});
		await display.getByRole("button", { name: "Pause", exact: true }).click();
		await display.getByRole("button", { name: "Play", exact: true }).waitFor();
		await page.screenshot({ path: path.join(output, "listener-paused.png") });
		await display.getByRole("button", { name: "Play", exact: true }).click();
		await display.getByText(/^Playing(?: · fine-tuning sync)?$/).waitFor();
		await step(
			report,
			"close desktop display and leave fullscreen",
			async () => {
				await display
					.getByRole("button", { name: "Exit theme display" })
					.click();
				await display.waitFor({ state: "hidden" });
				await page.waitForFunction(() => !document.fullscreenElement, null, {
					polling: 50,
					timeout: 10_000,
				});
			},
		);
		// Exercise a browser-driven exit separately from the display's Close button.
		await delay(1800);
		await page.getByTestId("show-channel-colour").click();
		await step(report, "enter fullscreen for API exit", () =>
			page.waitForFunction(() => !!document.fullscreenElement, null, {
				polling: 50,
				timeout: 10_000,
			}),
		);
		await step(report, "Fullscreen API exit promise", () =>
			page.evaluate(() => document.exitFullscreen()),
		);
		await display.waitFor({ state: "hidden" });
		await page.getByTestId("show-channel-colour").click();
		await display.waitFor();
		assert.equal(
			await page.evaluate(() => document.fullscreenElement === null),
			true,
			"Immediate reopen uses viewport mode while native exit settles",
		);
		await delay(1800);
		assert.equal(
			await display.isVisible(),
			true,
			"Reopened display stays visible",
		);
		await display.getByText(/^Playing(?: · fine-tuning sync)?$/).waitFor();
		await page.screenshot({ path: path.join(output, "listener-reopened.png") });
		await page.keyboard.press("Escape");
		await display.waitFor({ state: "hidden" });
		await page.getByTestId("show-channel-colour").click();
		await step(report, "later fullscreen entry", () =>
			page.waitForFunction(() => !!document.fullscreenElement, null, {
				polling: 50,
				timeout: 10_000,
			}),
		);
		await display.getByRole("button", { name: "Exit theme display" }).click();
		await display.waitFor({ state: "hidden" });
		report.checks.push(
			"fullscreen API exit, immediate viewport reopen and later fullscreen entry",
		);
	});
	assert.deepEqual(
		errors,
		[],
		"Packaged pages have no uncaught renderer errors",
	);
	report.checks.push(
		"listener rendering",
		"channel colour display",
		"synthetic audio playback",
		"party channel switching and pause/resume",
		"renderer errors",
	);
}

async function main() {
	const artifact = process.argv[2];
	assert.ok(
		artifact,
		"Usage: node scripts/smoke-desktop.cjs PATH_TO_APP_OR_EXECUTABLE",
	);
	const executable = executablePath(artifact);
	assert.ok(
		fs.existsSync(executable),
		`Packaged executable is missing: ${executable}`,
	);
	const profile = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-packaged-smoke-"),
	);
	fs.writeFileSync(path.join(profile, "install-location-prompt-shown"), "");
	const output = path.resolve(
		"test-results",
		`packaged-${process.platform}-${process.arch}-${Date.now()}`,
	);
	fs.mkdirSync(output, { recursive: true });
	const report = {
		executable,
		platform: process.platform,
		arch: process.arch,
		version: packagedVersion(executable),
		scenario: process.argv.includes("--fullscreen-resize-stress")
			? "fullscreen-resize-stress"
			: "standard",
		checks: [],
		passed: false,
	};
	let logs = "";
	let child;
	let browser;
	let page;
	let timeout;
	try {
		await assertPortAvailable();
		const args = [
			"--remote-debugging-port=0",
			"--mute-audio",
			`--user-data-dir=${profile}`,
			...quietLaunchArgs(),
		];
		if (process.env.DISCOFISH_SMOKE_NO_SANDBOX === "1") {
			assert.equal(process.platform, "linux", "Sandbox override is Linux-only");
			args.push("--no-sandbox");
		}
		const environment = { ...process.env };
		// A downloaded app cannot rely on the checkout or pnpm's version metadata.
		for (const name of [
			"npm_package_version",
			"APP_VERSION",
			"ELECTRON_APP_VERSION",
			"ELECTRON_RUN_AS_NODE",
		]) {
			delete environment[name];
		}
		child = spawn(executable, args, {
			cwd: profile,
			env: environment,
			stdio: ["ignore", "pipe", "pipe"],
			detached: process.platform !== "win32",
		});
		child.stdout.on("data", (data) => {
			logs += data.toString();
		});
		child.stderr.on("data", (data) => {
			logs += data.toString();
		});
		const run = async () => {
			const endpoint = await waitForEndpoint(child, profile, () => logs);
			browser = await chromium.connectOverCDP(endpoint, { timeout: 15_000 });
			page = await hostPage(browser);
			await verifyUi(page, output, report);
			if (process.platform === "darwin")
				await verifyMacHelper(executable, report);
		};
		const failed = new Promise((_, reject) => child.once("error", reject));
		const timedOut = new Promise((_, reject) => {
			timeout = setTimeout(
				() => reject(new Error("Packaged smoke timed out after 90 seconds")),
				90_000,
			);
		});
		await Promise.race([run(), failed, timedOut]);
		report.passed = true;
	} catch (error) {
		report.error = error.message;
		report.errorStack = error.stack;
		await captureFailure(page, output, report);
		throw error;
	} finally {
		clearTimeout(timeout);
		console.log(`Local evidence: ${output}`);
		await finishSmoke({ child, browser, profile, output, report, logs });
	}
	console.log(`PASS: ${report.checks.join(", ")}`);
}

module.exports = { assertPortAvailable, connectStandInHelper, finishSmoke };
if (require.main === module) {
	main().catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
}
