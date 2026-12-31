import { afterEach, describe, expect, it, vi } from "vitest";
import { HelperRequests } from "./helper-requests";

afterEach(() => vi.useRealTimers());

describe("helper requests", () => {
	it("queues until connected and correlates out-of-order replies", async () => {
		const requests = new HelperRequests();
		const send = vi.fn();
		const first = requests.request({ type: "permission_status" });
		const second = requests.request({ type: "list_windows" });
		requests.connect(send);
		const [a, b] = send.mock.calls.map(([message]) => message);
		requests.receive({ requestId: b.requestId, windows: [] });
		requests.receive({ requestId: a.requestId, recording: "missing" });
		expect(await second).toHaveProperty("windows", []);
		expect(await first).toHaveProperty("recording", "missing");
	});

	it("expires queued requests so reconnect cannot trigger a stale prompt", async () => {
		vi.useFakeTimers();
		const requests = new HelperRequests();
		const result = expect(
			requests.request({ type: "request_permission" }, 50),
		).rejects.toHaveProperty("code", "helper_timeout");
		await vi.advanceTimersByTimeAsync(51);
		await result;
		const send = vi.fn();
		requests.connect(send);
		expect(send).not.toHaveBeenCalled();
	});

	it("propagates native denial and fails pending requests on disconnect", async () => {
		const requests = new HelperRequests();
		const send = vi.fn();
		requests.connect(send);
		const denied = requests.request({
			type: "start_capture",
			source: { kind: "microphone", deviceUID: "usb", channel: 1 },
		});
		requests.receive({
			requestId: send.mock.calls[0][0].requestId,
			code: "recording_permission_missing",
			error: "Enable recording",
		});
		await expect(denied).rejects.toHaveProperty(
			"code",
			"recording_permission_missing",
		);
		const pending = requests.request({ type: "permission_status" });
		requests.disconnect();
		await expect(pending).rejects.toHaveProperty("code", "helper_unavailable");
	});

	it("rejects an answer that isn't what was asked for", async () => {
		const requests = new HelperRequests();
		const send = vi.fn();
		requests.connect(send);
		const listing = requests.request({ type: "list_windows" });

		requests.receive({
			requestId: send.mock.calls[0][0].requestId,
			recording: "granted",
		});

		await expect(listing).rejects.toHaveProperty("code", "invalid_answer");
	});
});
