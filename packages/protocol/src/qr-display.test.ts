import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	createQrDisplayUrl,
	parseQrDisplayHash,
	type QrDisplayTargets,
} from "./qr-display.ts";

const browserUrl = "http://192.168.1.42:3456/";
const pairingCode = "y".repeat(52);

function parsedTargets(targets: QrDisplayTargets): QrDisplayTargets {
	return { browserUrl: targets.browserUrl, pairingCode: targets.pairingCode };
}

describe("QR display links", () => {
	for (const targets of [
		{ browserUrl },
		{ pairingCode },
		{ browserUrl, pairingCode },
	]) {
		it(`round-trips ${Object.keys(targets).join(" and ")} without sending details to the website`, () => {
			const url = new URL(createQrDisplayUrl(targets));
			assert.equal(
				url.origin + url.pathname,
				"https://discofishapp.com/display",
			);
			assert.equal(url.search, "");
			assert.deepEqual(parseQrDisplayHash(url.hash), parsedTargets(targets));
		});
	}

	for (const hash of [
		"",
		"#code=bad",
		"#browser=",
		"#browser=javascript:alert(1)",
		"#browser=https://user:pass@example.com/",
		"#browser=https://example.com/path",
		"#browser=http://192.168.1.1/?token=secret",
		"#browser=http://192.168.1.1/%23bad",
		`#code=${pairingCode}&code=${pairingCode}`,
		`#code=${pairingCode}&browser=bad`,
		`#browser=${"a".repeat(2049)}`,
	]) {
		it(`rejects malformed or unsafe joining details: ${hash.slice(0, 60)}`, () => {
			assert.equal(parseQrDisplayHash(hash), null);
		});
	}

	it("refuses an empty display and accepts IPv6 listener addresses", () => {
		assert.throws(() => createQrDisplayUrl({}));
		const targets = { browserUrl: "http://[fd00::1]:3456/" };
		assert.deepEqual(
			parseQrDisplayHash(new URL(createQrDisplayUrl(targets)).hash),
			parsedTargets(targets),
		);
	});
});
