import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	appPairingUrl,
	extractPairingCode,
	isPairingCode,
	isPairingDeepLink,
	pairingDeepLink,
	readHashPairingCode,
} from "./pairing.ts";
import { createQrDisplayUrl } from "./qr-display.ts";

const code = "y".repeat(52);

describe("pairing codes", () => {
	it("accepts only 52-character z-base-32 codes", () => {
		assert.equal(isPairingCode(code), true);
		assert.equal(isPairingCode("y".repeat(51)), false);
		assert.equal(isPairingCode("v".repeat(52)), false);
		assert.equal(isPairingCode(code.toUpperCase()), false);
	});
});

describe("pairing links", () => {
	it("builds the app deep link and the website app link", () => {
		assert.equal(pairingDeepLink(code), `discofish://pair?code=${code}`);
		assert.equal(
			appPairingUrl(code),
			`https://discofishapp.com/app#code=${code}`,
		);
	});

	it("recognises app deep links regardless of case", () => {
		assert.equal(isPairingDeepLink(pairingDeepLink(code)), true);
		assert.equal(isPairingDeepLink(`DISCOFISH://PAIR?code=${code}`), true);
		assert.equal(isPairingDeepLink("http://192.168.1.5:3456/"), false);
	});

	it("refuses a repeated deep link parameter, which arrives as a list", () => {
		assert.equal(extractPairingCode([code, code]), null);
	});

	it("reads a valid code from a fragment parameter", () => {
		assert.equal(readHashPairingCode(`#code=${code}`), code);
		assert.equal(
			readHashPairingCode(`#pairingCode=${code}`, "pairingCode"),
			code,
		);
		assert.equal(readHashPairingCode(`#pairingCode=${code}`), null);
		assert.equal(readHashPairingCode("#code=invalid"), null);
		assert.equal(readHashPairingCode(""), null);
	});
});

describe("mobile pairing scanner and paste", () => {
	it("takes the code from the host's display link", () => {
		const displayLink = createQrDisplayUrl({
			browserUrl: "http://192.168.1.5:3456",
			pairingCode: code,
		});

		assert.equal(extractPairingCode(displayLink), code);
	});

	for (const input of [
		code,
		pairingDeepLink(code),
		appPairingUrl(code),
		`  https://discofishapp.com/app#code=${code}\n`,
		`discofish://pair?code= ${code} `,
	]) {
		it(`accepts a pairing code from ${JSON.stringify(input)}`, () => {
			assert.equal(extractPairingCode(input), code);
		});
	}

	for (const input of [
		"https://discofishapp.com/app",
		"https://discofishapp.com/app#code=invalid",
		`https://discofishapp.com/app#code=${"y".repeat(51)}`,
		`https://discofishapp.com/app#code=${"v".repeat(52)}`,
		`https://discofishapp.com/app?code=${code}`,
		`http://discofishapp.com/app#code=${code}`,
		`https://example.com/app#code=${code}`,
		`https://discofishapp.com.example.com/app#code=${code}`,
		`https://discofishapp.com@elsewhere.com/app#code=${code}`,
		`https://discofishapp.com/other#code=${code}`,
		"https://[invalid",
		"discofish://pair?code=invalid",
		"",
	]) {
		it(`rejects an invalid pairing link: ${JSON.stringify(input)}`, () => {
			assert.equal(extractPairingCode(input), null);
		});
	}
});
