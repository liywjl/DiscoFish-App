// @vitest-environment node
import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { ignoreClosedOutput } from "./closed-output";

function emitError(stream: EventEmitter, code: string) {
	stream.emit("error", Object.assign(new Error(code), { code }));
}

it.each([
	["EPIPE", "a closed pipe"],
	["EIO", "a closed terminal"],
])("carries on after %s, from %s", (code) => {
	const stream = new EventEmitter();
	ignoreClosedOutput(stream);

	expect(() => emitError(stream, code)).not.toThrow();
});

it("still reports any other failure writing output", () => {
	const stream = new EventEmitter();
	ignoreClosedOutput(stream);

	expect(() => emitError(stream, "ENOSPC")).toThrow("ENOSPC");
});
