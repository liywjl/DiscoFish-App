import { describe, expect, it } from "vitest";
import { describeStartupFailure } from "./startup-failure";

describe("startup failure message", () => {
	it("explains a taken port instead of quitting silently", () => {
		const error = Object.assign(new Error("listen EADDRINUSE"), {
			code: "EADDRINUSE",
		});
		expect(describeStartupFailure(error, 3456)).toContain(
			"Port 3456 is already in use",
		);
	});

	it("passes other failures through", () => {
		expect(describeStartupFailure(new Error("disk full"), 3456)).toContain(
			"disk full",
		);
	});
});
