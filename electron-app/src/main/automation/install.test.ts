import { describe, expect, it } from "vitest";
import { launcherContents } from "./install";

describe("the Windows launcher", () => {
	const lines = (text: string) => text.split("\r\n");

	it("switches cmd.exe to UTF-8 before a non-ASCII path", () => {
		const launcher = lines(
			launcherContents("C:\\Users\\José\\DiscoFish.exe", [], "win32"),
		);
		const codePage = launcher.indexOf("chcp 65001 >nul");

		expect(codePage).toBeGreaterThan(-1);
		expect(codePage).toBeLessThan(
			launcher.findIndex((line) => line.includes("José")),
		);
	});

	it("does the same for a non-ASCII connection path beside an ASCII install", () => {
		const launcher = launcherContents(
			"C:\\DiscoFish\\DiscoFish.exe",
			["--connection", "C:\\Users\\José\\connection.json"],
			"win32",
		);

		expect(launcher).toContain("chcp 65001");
	});

	it("leaves the console alone for an ASCII path", () => {
		const launcher = launcherContents("C:\\Apps\\DiscoFish.exe", [], "win32");

		expect(launcher).not.toContain("chcp");
	});

	it("keeps the marker in the first two lines, where it is checked", () => {
		const launcher = lines(
			launcherContents("C:\\Users\\José\\DiscoFish.exe", [], "win32"),
		);

		expect(launcher.slice(0, 2).join("\n")).toContain(
			"DiscoFish managed command launcher",
		);
	});
});
