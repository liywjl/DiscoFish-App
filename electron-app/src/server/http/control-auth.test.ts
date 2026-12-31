import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import {
	controlTokensMatch,
	generateControlToken,
	isLoopbackAddress,
	redactControlToken,
	requireControlToken,
} from "./control-auth";

describe("generateControlToken", () => {
	it("produces a 64-char hex string that differs each call", () => {
		const a = generateControlToken();
		const b = generateControlToken();
		expect(a).toMatch(/^[0-9a-f]{64}$/);
		expect(b).toMatch(/^[0-9a-f]{64}$/);
		expect(a).not.toBe(b);
	});
});

describe("controlTokensMatch", () => {
	const token = generateControlToken();

	it("accepts the exact token", () => {
		expect(controlTokensMatch(token, token)).toBe(true);
	});

	it("rejects a wrong, missing, empty, or non-string token", () => {
		expect(controlTokensMatch(token, `${token}x`)).toBe(false);
		expect(controlTokensMatch(token, token.slice(0, -1))).toBe(false);
		expect(controlTokensMatch(token, "")).toBe(false);
		expect(controlTokensMatch(token, undefined)).toBe(false);
		expect(controlTokensMatch(token, null)).toBe(false);
		expect(controlTokensMatch(token, 12345)).toBe(false);
	});
});

describe("isLoopbackAddress", () => {
	it("recognizes loopback forms", () => {
		expect(isLoopbackAddress("127.0.0.1")).toBe(true);
		expect(isLoopbackAddress("::1")).toBe(true);
		expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
		expect(isLoopbackAddress("127.5.5.5")).toBe(true);
	});

	it("rejects LAN and empty addresses", () => {
		expect(isLoopbackAddress("192.168.1.20")).toBe(false);
		expect(isLoopbackAddress("10.0.0.4")).toBe(false);
		expect(isLoopbackAddress("::ffff:192.168.1.20")).toBe(false);
		expect(isLoopbackAddress(undefined)).toBe(false);
		expect(isLoopbackAddress("")).toBe(false);
	});
});

describe("requireControlToken middleware", () => {
	const token = generateControlToken();

	function run(headerValue: string | undefined) {
		const mw = requireControlToken(token);
		const req = { header: () => headerValue };
		const res = {
			statusCode: 0,
			body: undefined as unknown,
			status(code: number) {
				this.statusCode = code;
				return this;
			},
			json(payload: unknown) {
				this.body = payload;
				return this;
			},
		};
		const next = vi.fn();
		mw(req as unknown as Request, res as unknown as Response, next);
		return { res, next };
	}

	it("calls next() when the header matches", () => {
		const { res, next } = run(token);
		expect(next).toHaveBeenCalledOnce();
		expect(res.statusCode).toBe(0);
	});

	it("responds 403 without calling next() when the header is wrong or absent", () => {
		for (const value of [undefined, "", "nope"]) {
			const { res, next } = run(value);
			expect(next).not.toHaveBeenCalled();
			expect(res.statusCode).toBe(403);
			expect(res.body).toEqual({ error: "Forbidden" });
		}
	});
});

describe("redactControlToken", () => {
	const TOKEN = "a".repeat(64);

	it("redacts the token in a helper connect URL", () => {
		const line = `Connecting to ws://localhost:3456/api/audio-input?token=${TOKEN}...`;
		const out = redactControlToken(line);
		expect(out).not.toContain(TOKEN);
		expect(out).toContain("token=[redacted]");
	});

	it("redacts the token when it isn't the first query parameter", () => {
		const out = redactControlToken(`ws://h/api?x=1&token=${TOKEN}&y=2`);
		expect(out).not.toContain(TOKEN);
		expect(out).toBe("ws://h/api?x=1&token=[redacted]&y=2");
	});

	it("leaves unrelated text alone", () => {
		expect(redactControlToken("no secrets here")).toBe("no secrets here");
	});
});
