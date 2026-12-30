// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const appDirectory = path.resolve(__dirname, "../..");
const forgeConfig = fs.readFileSync(
	path.join(appDirectory, "forge.config.ts"),
	"utf8",
);
const iconBase = forgeConfig.match(/icon:\s*"([^"]+)"/)?.[1] ?? "";

// Packaging looks for the icon with the platform's extension and silently keeps
// Electron's own when the file isn't there.
describe("packaged app icons", () => {
	it.each([
		[".ico", Buffer.from([0, 0, 1, 0])],
		[".icns", Buffer.from("icns")],
	])("includes a real %s for the configured icon", (extension, signature) => {
		const file = path.join(appDirectory, `${iconBase}${extension}`);

		expect(fs.existsSync(file)).toBe(true);
		expect(fs.readFileSync(file).subarray(0, signature.length)).toEqual(
			signature,
		);
	});

	it("gives the Windows installer the app's icon, not Squirrel's", () => {
		const setupIcon = forgeConfig.match(/setupIcon:\s*"([^"]+)"/)?.[1] ?? "";
		const iconUrl = forgeConfig.match(/iconUrl:\s*"([^"]+)"/)?.[1] ?? "";

		expect(setupIcon).toBe(`${iconBase}.ico`);
		expect(iconUrl).toMatch(/^https:\/\/discofishapp\.com\//);
	});
});
