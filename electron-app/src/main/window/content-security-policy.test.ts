// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CONTENT_SECURITY_POLICY } from "../../server/http/security-headers";
import { allowSources } from "./content-security-policy";

describe("allowSources", () => {
	it("extends existing directives in place", () => {
		const policy = allowSources(CONTENT_SECURITY_POLICY, {
			"script-src": ["'unsafe-inline'"],
			"connect-src": ["ws://127.0.0.1:3456"],
		});
		expect(policy).toBe(
			CONTENT_SECURITY_POLICY.replace(
				"script-src 'self' 'wasm-unsafe-eval'",
				"script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'",
			).replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:3456"),
		);
	});

	it("adds a directive the policy lacks", () => {
		expect(allowSources("default-src 'self'", { "media-src": ["blob:"] })).toBe(
			"default-src 'self'; media-src blob:",
		);
	});
});
