import { describe, expect, it } from "vitest";
import { needsLoopbackClaim } from "./loopback-claim";

describe("loopback claim", () => {
	it("claims loopback only where a wildcard bind leaves it open to others", () => {
		expect(needsLoopbackClaim("0.0.0.0", "darwin")).toBe(true);
		expect(needsLoopbackClaim("::", "darwin")).toBe(true);
		expect(needsLoopbackClaim("127.0.0.1", "darwin")).toBe(false);
		expect(needsLoopbackClaim("0.0.0.0", "linux")).toBe(false);
		expect(needsLoopbackClaim("0.0.0.0", "win32")).toBe(false);
	});
});
