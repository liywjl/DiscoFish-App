// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createCommandService } from "./commands";

const unreachableHost = { port: 1, controlToken: "token" };

describe("command service capabilities", () => {
	it("reports the source kinds the capture backend offers", async () => {
		const execute = createCommandService({
			...unreachableHost,
			sourceKinds: ["windows", "microphones", "devices"],
		});
		expect(await execute({ command: "capabilities", args: {} })).toMatchObject({
			ok: true,
			data: { sourceKinds: ["windows", "microphones", "devices"] },
		});
	});

	it("refuses source kinds the capture backend lacks without asking the host", async () => {
		const execute = createCommandService({
			...unreachableHost,
			sourceKinds: ["windows"],
		});
		expect(
			await execute({
				command: "sources.list",
				args: { kind: "microphones" },
			}),
		).toMatchObject({ ok: false, error: { code: "UNSUPPORTED" } });
	});
});
