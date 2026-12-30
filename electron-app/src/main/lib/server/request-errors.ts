import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler } from "express";

function clientErrorStatus(error: unknown): number | null {
	if (typeof error !== "object" || error === null) return null;
	const { status, statusCode } = error as {
		status?: unknown;
		statusCode?: unknown;
	};
	const candidate = status ?? statusCode;
	const isClientError =
		typeof candidate === "number" && candidate >= 400 && candidate < 500;
	return isClientError ? candidate : null;
}

export function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error ? error.message : fallback;
}

export function jsonErrorHandler(): ErrorRequestHandler {
	return (error, _req, res, next) => {
		if (res.headersSent) {
			next(error);
			return;
		}
		const clientStatus = clientErrorStatus(error);
		if (clientStatus === null) {
			console.error("[server] request failed:", error);
		}
		const status = clientStatus ?? 500;
		res.status(status).json({ error: STATUS_CODES[status] ?? "Error" });
	};
}
