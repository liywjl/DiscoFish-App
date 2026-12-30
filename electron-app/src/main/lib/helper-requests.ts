import { randomUUID } from "node:crypto";

export class HelperRequestError extends Error {
	constructor(
		public code: string,
		message: string,
	) {
		super(message);
	}
}

type Reply = Record<string, unknown>;

export class HelperRequests {
	private send: ((message: unknown) => void) | null = null;
	private pending = new Map<
		string,
		{
			message: Reply;
			resolve: (reply: Reply) => void;
			reject: (error: Error) => void;
			timer: ReturnType<typeof setTimeout>;
		}
	>();

	connect(send: (message: unknown) => void) {
		this.send = send;
		for (const entry of this.pending.values()) send(entry.message);
	}

	disconnect() {
		this.send = null;
		for (const entry of this.pending.values()) {
			clearTimeout(entry.timer);
			entry.reject(
				new HelperRequestError(
					"helper_unavailable",
					"The audio helper disconnected. Restart DiscoFish to reconnect.",
				),
			);
		}
		this.pending.clear();
	}

	request(message: Reply, timeoutMs = 8000): Promise<Reply> {
		const requestId = randomUUID();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(requestId);
				reject(
					new HelperRequestError(
						"helper_timeout",
						"The audio helper did not respond. Finish the macOS prompt, or restart DiscoFish.",
					),
				);
			}, timeoutMs);
			const payload = { ...message, requestId };
			this.pending.set(requestId, { message: payload, resolve, reject, timer });
			this.send?.(payload);
		});
	}

	receive(reply: Reply) {
		if (typeof reply.requestId !== "string") return false;
		const entry = this.pending.get(reply.requestId);
		if (!entry) return false;
		clearTimeout(entry.timer);
		this.pending.delete(reply.requestId);
		if (typeof reply.error === "string") {
			entry.reject(
				new HelperRequestError(
					String(reply.code || "capture_failed"),
					reply.error,
				),
			);
		} else entry.resolve(reply);
		return true;
	}
}
