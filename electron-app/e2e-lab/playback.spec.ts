import net from "node:net";
import type { Diagnostics } from "@discofish/protocol";
import { expect, type Page, test } from "@playwright/test";
import { keepListenerSocketOnPage } from "../e2e/fixtures/listener-socket";

type Snapshot = ReturnType<Diagnostics["snapshot"]>;
declare global {
	interface Window {
		discofishDiagnostics: { snapshot: () => Snapshot };
		labSockets: WebSocket[];
		labAudio: { rms: number; frequencyHz: number }[];
	}
}

function labToken() {
	const token = process.env.DISCOFISH_LAB_TOKEN;
	if (!token) throw new Error("DISCOFISH_LAB_TOKEN is not set");
	return token;
}

async function audioSnapshot(page: Page) {
	return page.evaluate(() => window.labAudio.slice(-5));
}

async function expectTone(page: Page, frequency: number) {
	await expect
		.poll(async () => {
			const samples = await audioSnapshot(page);
			return (
				samples.length === 5 &&
				samples.every(
					(sample) =>
						sample.rms > 0.05 &&
						sample.rms < 0.3 &&
						Math.abs(sample.frequencyHz - frequency) < 70,
				)
			);
		})
		.toBe(true);
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		window.labSockets = [];
		window.labAudio = [];
		const NativeSocket = window.WebSocket;
		window.WebSocket = class extends NativeSocket {
			constructor(url: string | URL, protocols?: string | string[]) {
				super(url, protocols);
				window.labSockets.push(this);
			}
		};
		function measureTone(buffer: AudioBuffer) {
			const samples = buffer.getChannelData(0);
			let squares = 0;
			let crossings = 0;
			for (let index = 0; index < samples.length; index++) {
				squares += samples[index] ** 2;
				const risesThroughZero =
					index > 0 && samples[index - 1] <= 0 && samples[index] > 0;
				if (risesThroughZero) crossings++;
			}
			return {
				rms: Math.sqrt(squares / samples.length),
				frequencyHz: crossings / buffer.duration,
			};
		}
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...args) {
			if (this.buffer) {
				window.labAudio.push(measureTone(this.buffer));
				if (window.labAudio.length > 100) window.labAudio.shift();
			}
			return start.apply(this, args);
		};
	});
});

test.afterEach(async ({ page, request }, info) => {
	const listener = await page
		.evaluate(() => window.discofishDiagnostics?.snapshot())
		.catch(() => null);
	await info.attach("listener-diagnostics", {
		body: JSON.stringify(listener, null, 2),
		contentType: "application/json",
	});
	const response = await request.get("/api/host/diagnostics", {
		headers: { "x-control-token": labToken() },
	});
	await info.attach("host-diagnostics", {
		body: await response.body(),
		contentType: "application/json",
	});
});

test("decodes Opus, switches tones and pauses/resumes", async ({
	page,
}, info) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/");
	await expect(page.getByTestId("channel-option")).toHaveCount(2);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expectTone(page, 440);
	const events = await page.evaluate(
		() => window.discofishDiagnostics.snapshot().events,
	);
	expect(
		events.some(
			(event) => event.name === "transport.subscribed" && event.values.opus,
		),
	).toBe(true);
	await page.getByTestId("channel-option").nth(1).click();
	await expectTone(page, 880);
	await page.screenshot({ path: info.outputPath("synthetic-playback.png") });
	await page.getByRole("button", { name: "Pause", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Play", exact: true }),
	).toBeVisible();
	await page.evaluate(() => {
		window.labAudio = [];
	});
	await page.waitForTimeout(250);
	expect(await audioSnapshot(page)).toHaveLength(0);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expectTone(page, 880);
	expect(errors).toEqual([]);
});

test("reconnects and resumes the selected channel without refresh", async ({
	page,
}) => {
	await page.addInitScript(keepListenerSocketOnPage);
	await page.goto("/");
	await expect(page.getByTestId("channel-option")).toHaveCount(2);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expectTone(page, 440);
	await page.getByTestId("channel-option").nth(1).click();
	await expectTone(page, 880);
	await page.evaluate(() => {
		for (const socket of window.labSockets) socket.close();
		window.labAudio = [];
	});
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					window.discofishDiagnostics.snapshot().counts[
						"transport.connected"
					] ?? 0,
			),
		)
		.toBeGreaterThanOrEqual(2);
	await expectTone(page, 880);
	await expect(page.getByTestId("channel-option").nth(1)).toHaveAttribute(
		"aria-pressed",
		"true",
	);
});

// A roaming phone's old connection neither closes nor errors: packets just stop.
async function startBlackHoleableProxy(targetPort: number) {
	const connections = new Set<{ isForwarding: boolean }>();
	const sockets = new Set<net.Socket>();
	const server = net.createServer((client) => {
		const upstream = net.connect(targetPort, "127.0.0.1");
		const connection = { isForwarding: true };
		connections.add(connection);
		for (const [from, to] of [
			[client, upstream],
			[upstream, client],
		]) {
			sockets.add(from);
			from.on("data", (data) => {
				if (connection.isForwarding) to.write(data);
			});
			from.on("error", () => undefined);
			from.on("close", () => {
				if (connection.isForwarding) to.destroy();
			});
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return {
		port: (server.address() as net.AddressInfo).port,
		blackHoleExistingConnections() {
			for (const connection of connections) connection.isForwarding = false;
		},
		close() {
			for (const socket of sockets) socket.destroy();
			server.close();
		},
	};
}

test("reconnects when the network silently stops delivering", async ({
	page,
	baseURL,
}) => {
	const proxy = await startBlackHoleableProxy(
		Number(new URL(baseURL ?? "").port),
	);
	try {
		await page.goto(`http://127.0.0.1:${proxy.port}/`);
		await expect(page.getByTestId("channel-option")).toHaveCount(2);
		await page.getByRole("button", { name: "Play", exact: true }).click();
		await expectTone(page, 440);

		proxy.blackHoleExistingConnections();
		await page.evaluate(() => {
			window.labAudio = [];
		});

		await expect
			.poll(
				() =>
					page.evaluate(
						() =>
							window.discofishDiagnostics.snapshot().counts[
								"transport.connected"
							] ?? 0,
					),
				{ timeout: 20000 },
			)
			.toBeGreaterThanOrEqual(2);
		await expectTone(page, 440);
	} finally {
		proxy.close();
	}
});

test("keeps host diagnostic exports behind control authentication", async ({
	request,
}) => {
	const response = await request.get("/api/host/diagnostics");
	expect(response.status()).toBe(403);
});
