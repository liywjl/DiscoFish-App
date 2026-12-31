import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Swift capture sample handling", () => {
	it("does not apply a fixed gain boost before sending Float32 samples", () => {
		const source = fs.readFileSync(
			path.resolve(__dirname, "../../../swift-helper/Sources/main.swift"),
			"utf8",
		);

		expect(source).not.toContain("* 2.0");
		expect(source).not.toContain("gain boost");
	});
});
