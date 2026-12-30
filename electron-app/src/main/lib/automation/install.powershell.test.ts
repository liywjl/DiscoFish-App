import { describe, expect, it } from "vitest";
import { createLauncher } from "./install";

// PowerShell treats all four of these as single quotes inside a string.
const POWERSHELL_QUOTES = /['\u2018\u2019\u201a\u201b]/;

function closesEarly(command: string) {
	const quoted = command.slice(command.indexOf("'") + 1);
	const body = quoted.slice(0, quoted.lastIndexOf("'"));
	const withoutEscapes = body.replace(/(['\u2018\u2019\u201a\u201b])\1/g, "");
	return POWERSHELL_QUOTES.test(withoutEscapes);
}

describe("the PowerShell command shown for Windows", () => {
	it.each([
		"O'Brien",
		"O\u2019Brien",
		"O\u2018Brien",
	])("stays one string for a profile named %s", async (name) => {
		const launcher = createLauncher({
			executable: "C:\\DiscoFish.exe",
			args: [],
			platform: "win32",
			directory: `C:\\Users\\${name}`,
		});

		const { command } = await launcher.status(true);

		expect(closesEarly(command)).toBe(false);
	});
});
