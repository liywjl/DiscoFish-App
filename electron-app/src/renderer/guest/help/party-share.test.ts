import { extractPairingCode } from "@discofish/protocol";
import { describe, expect, it } from "vitest";
import { isBridgeUrl } from "../../../../../mobile-app/lib/webview-origin";
import { partyShareUrl } from "./party-share";

const code = "y".repeat(52);

describe("party share links", () => {
	it("shares the app's session code in a link the mobile scanner accepts", () => {
		const page = new URL(`http://127.0.0.1:52341/#pairingCode=${code}`);
		expect(isBridgeUrl(page.href, 52341)).toBe(true);
		const link = partyShareUrl(page);
		expect(link).toBe(`discofish://pair?code=${code}`);
		expect(extractPairingCode(link ?? "")).toBe(code);
	});

	it.each([
		"127.0.0.1",
		"localhost",
		"[::1]",
	])("never shares %s without a valid session code", (host) => {
		expect(partyShareUrl(new URL(`http://${host}:52341/`))).toBeNull();
		expect(
			partyShareUrl(new URL(`http://${host}:52341/#pairingCode=invalid`)),
		).toBeNull();
	});

	it("keeps LAN browser links and excludes query parameters and fragments", () => {
		expect(
			partyShareUrl(
				new URL(`http://192.168.1.5:3456/?token=private#pairingCode=${code}`),
			),
		).toBe("http://192.168.1.5:3456/");
	});
});
