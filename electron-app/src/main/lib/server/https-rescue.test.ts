import { describe, expect, it } from "vitest";
import { buildHttpRedirectUrl } from "./https-rescue";

describe("buildHttpRedirectUrl", () => {
	it("rebuilds the plain http URL from the Host header", () => {
		expect(buildHttpRedirectUrl("192.168.1.110:3456", "/")).toBe(
			"http://192.168.1.110:3456/",
		);
	});

	it("preserves the request path and query", () => {
		expect(buildHttpRedirectUrl("192.168.1.110:3456", "/listen?ch=2")).toBe(
			"http://192.168.1.110:3456/listen?ch=2",
		);
	});

	it("falls back to / for missing or malformed request URLs", () => {
		expect(buildHttpRedirectUrl("host:1", undefined)).toBe("http://host:1/");
		expect(buildHttpRedirectUrl("host:1", "no-slash")).toBe("http://host:1/");
		expect(buildHttpRedirectUrl("host:1", "/back\\slash")).toBe(
			"http://host:1/",
		);
	});

	it("supports IPv6 literal hosts", () => {
		expect(buildHttpRedirectUrl("[fe80::1]:3456", "/")).toBe(
			"http://[fe80::1]:3456/",
		);
	});

	it("rejects missing or injection-prone Host headers", () => {
		expect(buildHttpRedirectUrl(undefined, "/")).toBeNull();
		expect(buildHttpRedirectUrl("", "/")).toBeNull();
		expect(buildHttpRedirectUrl("evil.com\r\nSet-Cookie: x", "/")).toBeNull();
		expect(buildHttpRedirectUrl("host/with/path", "/")).toBeNull();
		expect(buildHttpRedirectUrl("host name", "/")).toBeNull();
	});
});
