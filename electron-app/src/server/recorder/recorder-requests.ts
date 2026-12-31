import { randomUUID } from "node:crypto";
import {
	type RecorderAnswer,
	type RecorderRequest,
	recorderAnswers,
} from "../../shared/recorder-messages";
import type { JsonRecord } from "../http/json-record";

const DEFAULT_TIMEOUT_MS = 8000;

export class RecorderRequestError extends Error {
	constructor(
		public code: string,
		message: string,
	) {
		super(message);
	}
}

type SendRequest = (request: RecorderRequest & { requestId: string }) => void;

type PendingRequest = {
	request: RecorderRequest & { requestId: string };
	resolve(answer: unknown): void;
	reject(error: RecorderRequestError): void;
	timer: ReturnType<typeof setTimeout>;
};

export class RecorderRequests {
	private send: SendRequest | null = null;
	private readonly pending = new Map<string, PendingRequest>();

	connect(send: SendRequest) {
		this.send = send;
		for (const { request } of this.pending.values()) send(request);
	}

	disconnect() {
		this.send = null;
		for (const requestId of [...this.pending.keys()])
			this.take(requestId)?.reject(
				new RecorderRequestError(
					"helper_unavailable",
					"The audio recorder disconnected. Restart DiscoFish to reconnect.",
				),
			);
	}

	request<Request extends RecorderRequest>(
		message: Request,
		timeoutMs = DEFAULT_TIMEOUT_MS,
	): Promise<RecorderAnswer<Request["type"]>> {
		const requestId = randomUUID();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.take(requestId);
				reject(
					new RecorderRequestError(
						"helper_timeout",
						"The audio recorder did not respond. Finish any permission prompt, or restart DiscoFish.",
					),
				);
			}, timeoutMs);
			const request = { ...message, requestId };
			this.pending.set(requestId, { request, resolve, reject, timer });
			this.send?.(request);
		});
	}

	receive(reply: JsonRecord): boolean {
		const entry = this.take(String(reply.requestId));
		if (!entry) return false;
		if (typeof reply.error === "string") {
			entry.reject(
				new RecorderRequestError(
					String(reply.code || "capture_failed"),
					reply.error,
				),
			);
			return true;
		}
		const answer = recorderAnswers[entry.request.type].safeParse(reply);
		if (answer.success) entry.resolve(answer.data);
		else
			entry.reject(
				new RecorderRequestError(
					"invalid_answer",
					"The audio recorder sent an answer DiscoFish can't read. Restart DiscoFish.",
				),
			);
		return true;
	}

	private take(requestId: string): PendingRequest | undefined {
		const entry = this.pending.get(requestId);
		if (!entry) return undefined;
		clearTimeout(entry.timer);
		this.pending.delete(requestId);
		return entry;
	}
}
