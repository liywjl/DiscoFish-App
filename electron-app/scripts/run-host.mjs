import { spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const require = createRequire(import.meta.url);
const directory = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv
	.slice(2)
	.filter((value, index) => index !== 0 || value !== "--");

function build(script, scriptArgs) {
	const result = spawnSync(process.execPath, [script, ...scriptArgs], {
		cwd: directory,
		stdio: "inherit",
	});
	if (result.error) console.error(result.error.message);
	if (result.status !== 0) process.exit(result.status ?? 1);
}

build(require.resolve("typescript/bin/tsc"), ["-p", "tsconfig.main.json"]);
let options;
try {
	const { parseCliOptions } = require("../dist/main/main/cli/cli-options.js");
	options = parseCliOptions(args);
} catch (error) {
	console.error(error.message);
	process.exit(1);
}

if (!options.help && !options.listInputs) {
	const vite = path.join(
		path.dirname(require.resolve("vite/package.json")),
		"bin/vite.js",
	);
	build(vite, ["build"]);
}
if (!options.help && process.platform === "darwin" && !options.helperPath) {
	const result = spawnSync("bash", ["swift-helper/build.sh"], {
		cwd: directory,
		stdio: "inherit",
	});
	if (result.error) console.error(result.error.message);
	if (result.status !== 0) process.exit(result.status ?? 1);
}

const child = spawn(process.execPath, ["dist/main/main/cli.js", ...args], {
	cwd: directory,
	stdio: "inherit",
});
const interrupt = () => child.kill("SIGINT");
const terminate = () => child.kill("SIGTERM");
process.on("SIGINT", interrupt);
process.on("SIGTERM", terminate);
child.once("error", (error) => {
	console.error(error.message);
	process.exitCode = 1;
});
child.once("exit", (code) => {
	process.removeListener("SIGINT", interrupt);
	process.removeListener("SIGTERM", terminate);
	process.exitCode = code ?? 1;
});
