// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseCliOptions } from "./cli-options";

describe("terminal arguments", () => {
	it("accepts listing, help and a named source with pnpm's separator", () => {
		expect(parseCliOptions(["--list-inputs"]).listInputs).toBe(true);
		expect(parseCliOptions(["--help"]).help).toBe(true);
		expect(
			parseCliOptions([
				"--",
				"--source",
				"4294967295",
				"--name",
				"Dance floor",
				"--port",
				"4567",
				"--p2p",
			]),
		).toMatchObject({
			sourceId: 4294967295,
			name: "Dance floor",
			port: 4567,
			p2p: true,
		});
	});

	it("enables Iroh alongside installed-mobile pairing", () => {
		expect(
			parseCliOptions(["--source", "1", "--iroh", "internet", "--p2p"]),
		).toMatchObject({ iroh: "internet", p2p: true });
	});
	it.each([
		["--source", "1", "--iroh", "invalid"],
		["--list-inputs", "--iroh", "direct"],
		[],
		["--unknown"],
		["--source", "0"],
		["--source", "1.5"],
		["--source", "4294967296"],
		["--source", "1", "--port", "65536"],
		["--source", "1", "--port", "-1"],
		["--source", "1", "--name", " "],
		["--list-inputs", "--source", "1"],
		["--list-inputs", "--p2p"],
	])("rejects invalid or conflicting arguments %j", (...args) => {
		expect(() => parseCliOptions(args)).toThrow();
	});
});
