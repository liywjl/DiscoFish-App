import assert from "node:assert/strict";
import test from "node:test";
import { isExternalLinkClick, isExternalLinkUrl } from "./external-link.ts";

test("allows https links to the DiscoFish site and its subdomains", () => {
	for (const url of [
		"https://discofishapp.com",
		"https://discofishapp.com/privacy",
		"https://www.discofishapp.com/?ref=app",
		"https://DISCOFISHAPP.com:443/",
	]) {
		assert.equal(isExternalLinkUrl(url), true, url);
	}
});

test("rejects other schemes, hosts, credentials and ports", () => {
	for (const url of [
		"http://discofishapp.com",
		"https://discofishapp.com.evil.example",
		"https://evildiscofishapp.com",
		"https://evil.example/discofishapp.com",
		"https://discofishapp.com@evil.example",
		"https://user@discofishapp.com",
		"https://user:pass@discofishapp.com",
		"https://discofishapp.com:8443",
		"sms:123",
		"intent://discofishapp.com#Intent;scheme=https;end",
		"javascript:alert(1)",
		"http://127.0.0.1:8080/",
		"not a url",
		"",
	]) {
		assert.equal(isExternalLinkUrl(url), false, url);
	}
});

test("on iOS only user clicks open the site externally", () => {
	const url = "https://discofishapp.com";
	assert.equal(
		isExternalLinkClick({ url, navigationType: "click" }, "ios"),
		true,
	);
	for (const navigationType of [
		"other",
		"formsubmit",
		"reload",
		"backforward",
		undefined,
	]) {
		assert.equal(
			isExternalLinkClick({ url, navigationType }, "ios"),
			false,
			navigationType,
		);
	}
	assert.equal(
		isExternalLinkClick({ url: "sms:123", navigationType: "click" }, "ios"),
		false,
	);
});

test("on Android, which reports no navigation type, only the allowlist applies", () => {
	assert.equal(
		isExternalLinkClick(
			{ url: "https://discofishapp.com", navigationType: "other" },
			"android",
		),
		true,
	);
	assert.equal(
		isExternalLinkClick(
			{ url: "https://evil.example", navigationType: "other" },
			"android",
		),
		false,
	);
});
