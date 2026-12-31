import { expect, type Page, test } from "@playwright/test";

type CountsByName = Record<string, number | undefined>;

declare global {
	interface Window {
		pageStreamSockets: string[];
		scheduledPeaks: number[];
		discofishDiagnostics: { snapshot: () => { counts: CountsByName } };
	}
}

function connectionCount(page: Page) {
	return page.evaluate(
		() =>
			window.discofishDiagnostics.snapshot().counts["transport.connected"] ?? 0,
	);
}

const STREAM_WORKER = /listener-stream\.worker/;

test("streams a real server tone through the listener decode worker", async ({
	page,
}) => {
	await page.addInitScript(() => {
		window.pageStreamSockets = [];
		window.scheduledPeaks = [];
		const NativeSocket = window.WebSocket;
		window.WebSocket = class extends NativeSocket {
			constructor(url: string | URL, protocols?: string | string[]) {
				super(url, protocols);
				if (String(url).includes("/api/stream-ws")) {
					window.pageStreamSockets.push(String(url));
				}
			}
		};
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...args) {
			const samples = this.buffer?.getChannelData(0) ?? new Float32Array();
			window.scheduledPeaks.push(
				samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0),
			);
			return start.apply(this, args);
		};
	});
	const worker = page.waitForEvent("worker", (candidate) =>
		STREAM_WORKER.test(candidate.url()),
	);

	await page.goto("/");
	await worker;
	await expect.poll(() => connectionCount(page)).toBeGreaterThanOrEqual(1);
	await page.getByTestId("audio-diagnostics-button").click();
	await page.getByTestId("diagnostics-server-440").click();

	await expect
		.poll(() =>
			page.evaluate(
				() => window.scheduledPeaks.filter((peak) => peak > 0.01).length,
			),
		)
		.toBeGreaterThan(3);
	expect(await page.evaluate(() => window.pageStreamSockets)).toEqual([]);
	const counts = await page.evaluate(
		() => window.discofishDiagnostics.snapshot().counts,
	);
	expect(counts["codec.main-thread"]).toBeUndefined();
});
