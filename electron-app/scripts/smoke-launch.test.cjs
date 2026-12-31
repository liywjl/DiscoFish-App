const assert = require("node:assert/strict");
const test = require("node:test");
const { quietLaunchArgs } = require("./smoke-launch.cjs");

test("Mac app tests stay off the screen and out of the keychain", () => {
	assert.deepEqual(quietLaunchArgs([], "darwin"), [
		"--use-mock-keychain",
		"--in-background",
	]);
});

test("--on-screen shows the window for a real fullscreen check", () => {
	assert.deepEqual(quietLaunchArgs(["--on-screen"], "darwin"), [
		"--use-mock-keychain",
	]);
});

test("other systems launch as before", () => {
	assert.deepEqual(quietLaunchArgs([], "linux"), []);
});
