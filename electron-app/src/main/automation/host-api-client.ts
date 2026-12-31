import { loopbackOrigin } from "../../shared/loopback";
import { HOST_REQUEST_TIMEOUT_MS } from "./request-timeouts";

export class HostApiError extends Error {
	constructor(
		public code: string | undefined,
		message: string,
	) {
		super(message);
	}
}

type HostApiRequest = <T = Record<string, unknown>>(
	endpoint: string,
	body?: unknown,
) => Promise<T>;

function requestSignal(signal: AbortSignal | undefined): AbortSignal {
	const timeout = AbortSignal.timeout(HOST_REQUEST_TIMEOUT_MS);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export function createHostApiClient({
	port,
	controlToken,
	signal,
}: {
	port: number;
	controlToken: string;
	signal?: AbortSignal;
}): HostApiRequest {
	return async <T>(endpoint: string, body?: unknown) => {
		const hasBody = body !== undefined;
		const response = await fetch(
			`${loopbackOrigin(port)}/api/host/${endpoint}`,
			{
				method: hasBody ? "POST" : "GET",
				headers: {
					"x-control-token": controlToken,
					"content-type": "application/json",
				},
				body: hasBody ? JSON.stringify(body) : undefined,
				signal: requestSignal(signal),
				redirect: "error",
			},
		);
		const result = (await response.json()) as T & {
			code?: string;
			error?: string;
		};
		if (!response.ok) {
			throw new HostApiError(
				result.code,
				result.error ?? `Host request failed (${response.status}).`,
			);
		}
		return result;
	};
}
