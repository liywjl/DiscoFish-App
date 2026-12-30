const assert = require("node:assert/strict");
const { test } = require("node:test");
const { finalizeMacSignature } = require("./finalize-mac-signature.cjs");

test("repairs a local bundle before verifying the final signature", () => {
	const calls = [];
	const app = "/Test App/DiscoFish.app";
	finalizeMacSignature(app, false, (command, args) =>
		calls.push({ command, args }),
	);
	assert.equal(calls.length, 2);
	assert.equal(calls[0].command, "codesign");
	assert.equal(calls[0].args[calls[0].args.indexOf("--sign") + 1], "-");
	assert.equal(calls[0].args.at(-1), app);
	assert.ok(calls[1].args.includes("--verify"));
	assert.ok(calls[1].args.includes("--strict"));
	assert.equal(calls[1].args.at(-1), app);
});

test("only verifies a release bundle and propagates an integrity failure", () => {
	const calls = [];
	const failure = new Error("invalid signature");
	assert.throws(
		() =>
			finalizeMacSignature("DiscoFish.app", true, (_command, args) => {
				calls.push(args);
				throw failure;
			}),
		(error) => error === failure,
	);
	assert.equal(calls.length, 1);
	assert.ok(calls[0].includes("--verify"));
	assert.ok(!calls[0].includes("--sign"));
});
