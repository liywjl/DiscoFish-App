import { describe, expect, it } from "vitest";
import {
	checkHostHeader,
	isAllowedListenerOrigin,
	knownHostNames,
	originAuthority,
} from "./listener-guard";

describe("originAuthority", () => {
	it("returns host:port for http and https origins", () => {
		expect(originAuthority("http://192.168.1.5:3456")).toBe("192.168.1.5:3456");
		expect(originAuthority("https://192.168.1.5:3456")).toBe(
			"192.168.1.5:3456",
		);
	});

	it("returns null for absent, opaque, or non-http origins", () => {
		expect(originAuthority(undefined)).toBeNull();
		// Browsers send the literal string "null" for sandboxed/file: documents.
		expect(originAuthority("null")).toBeNull();
		expect(originAuthority("file://")).toBeNull();
		expect(originAuthority("chrome-extension://abcdef")).toBeNull();
	});
});

describe("isAllowedListenerOrigin", () => {
	it("allows a request with no Origin at all (non-browser client)", () => {
		// The load-test script and any native player connect this way. They could
		// always reach the port; the guard is only about browsers.
		expect(
			isAllowedListenerOrigin({ origin: undefined, host: "192.168.1.5:3456" }),
		).toBe(true);
	});

	it("allows a LAN listener whose page came from this server", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "http://192.168.1.5:3456",
				host: "192.168.1.5:3456",
			}),
		).toBe(true);
	});

	it("allows the https rescue server, where the schemes differ", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "https://192.168.1.5:3456",
				host: "192.168.1.5:3456",
			}),
		).toBe(true);
	});

	it("allows the phone WebView talking to its own loopback bridge", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "http://127.0.0.1:52341",
				host: "127.0.0.1:52341",
			}),
		).toBe(true);
	});

	it("refuses a third-party web page (the CSWSH case)", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "https://evil.example",
				host: "localhost:3456",
			}),
		).toBe(false);
	});

	it("refuses a page on the same host but a different port", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "http://localhost:8080",
				host: "localhost:3456",
			}),
		).toBe(false);
	});

	it("refuses an opaque origin", () => {
		expect(
			isAllowedListenerOrigin({ origin: "null", host: "localhost:3456" }),
		).toBe(false);
	});

	it("allows a configured dev origin across the port boundary", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "http://localhost:5173",
				host: "localhost:3456",
				devOrigins: ["http://localhost:5173"],
			}),
		).toBe(true);
	});

	it("does not allow the dev origin when the list is empty (production)", () => {
		expect(
			isAllowedListenerOrigin({
				origin: "http://localhost:5173",
				host: "localhost:3456",
				devOrigins: [],
			}),
		).toBe(false);
	});
});

describe("checkHostHeader", () => {
	const names = knownHostNames("Alexs-MacBook-Pro.example.com", [
		"http://devbox.example.com:5173",
	]);

	it.each([
		"192.168.1.5:3456",
		"127.0.0.1:52341",
		"[::1]:3456",
		"[fe80::1]:3456",
		"localhost:3456",
		"discofish.localhost",
		"alexs-macbook-pro.local:3456",
		"Alexs-MacBook-Pro:3456",
		"studio.lan:3456",
		"router.home.arpa",
		"alexs-macbook-pro.example.com:3456",
		"devbox.example.com:3456",
		"my_pc:3456",
		"Alexs-MacBook-Pro.local.:3456",
		"alexs-macbook-pro.example.com.",
		"laptop.tail1234.ts.net:3456",
		"studio.fritz.box:3456",
		"studio.attlocal.net:3456",
	])("allows %s", (host) => {
		expect(checkHostHeader(host, names)).toBe("allowed");
	});

	it("allows a request without Host, which no browser sends", () => {
		expect(checkHostHeader(undefined, names)).toBe("allowed");
	});

	it.each([
		"attacker.example:3456",
		"192.168.1.5.nip.io:3456",
		"local.attacker.example",
		"localhost.attacker.example",
		"attacker.example.",
		"attacker.box:3456",
		"ts.net.attacker.example",
	])("refuses the public name %s a DNS rebinding page would carry", (host) => {
		expect(checkHostHeader(host, names)).toBe("unknown");
	});

	it.each([
		"a:99999",
		"",
		"a b",
		"evil/path",
		"user@host",
	])("flags the malformed header %j", (host) => {
		expect(checkHostHeader(host, names)).toBe("malformed");
	});
});
