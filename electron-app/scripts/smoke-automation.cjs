const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { createAudioServer } = require("../dist/main/main/lib/server.js");
const {
	createCommandService,
} = require("../dist/main/main/lib/automation/commands.js");
const {
	startAutomationServer,
} = require("../dist/main/main/lib/automation/server.js");
const {
	createLauncher,
} = require("../dist/main/main/lib/automation/install.js");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
	StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");

async function runCli(launcherPath, args) {
	const { stdout } = await promisify(execFile)(
		launcherPath,
		[...args, "--json"],
		{ timeout: 20000 },
	);
	return JSON.parse(stdout);
}

async function main() {
	const executable = path.resolve(
		process.argv[2] || "out/DiscoFish-linux-x64/DiscoFish",
	);
	const runtimeArgs = process.argv.includes("--no-sandbox")
		? ["--no-sandbox"]
		: [];

	const directory = await fs.mkdtemp(
		path.join(os.tmpdir(), "discofish-automation-smoke-"),
	);
	const connection = path.join(directory, "private", "connection.json");
	const reservation = net.createServer();
	await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));
	const port = reservation.address().port;
	await new Promise((resolve) => reservation.close(resolve));
	let host, automation, client;
	try {
		host = createAudioServer({
			port,
			listenHost: "127.0.0.1",
			controlToken: "smoke-host-token",
		});
		await host.ready;
		automation = await startAutomationServer(
			createCommandService({
				port,
				controlToken: "smoke-host-token",
				sourceKinds: ["windows"],
			}),
			connection,
		);
		const launcher = createLauncher({
			executable,
			args: [...runtimeArgs, "--automation-cli", "--connection", connection],
			directory: path.join(directory, "user's bin"),
		});
		await launcher.install();
		const setup = await launcher.status(true);
		const cli = (args) => runCli(setup.launcherPath, args);
		assert.equal(
			(
				await cli([
					"channels",
					"create",
					"--id",
					"smoke",
					"--name",
					"Smoke channel",
				])
			).ok,
			true,
		);
		assert.equal(
			(await cli(["channels", "list"])).data.channels[0].name,
			"Smoke channel",
		);
		client = new Client({ name: "packaged-smoke", version: "1" });
		const config = JSON.parse(setup.mcpConfig).mcpServers.discofish;
		await client.connect(
			new StdioClientTransport({ ...config, stderr: "inherit" }),
		);
		assert.ok(
			(await client.listTools()).tools.some(
				(tool) => tool.name === "capture_start",
			),
		);
		assert.equal(
			(
				await client.callTool({
					name: "channels_rename",
					arguments: { id: "smoke", name: "Changed by MCP" },
				})
			).isError,
			false,
		);
		assert.equal(
			(await cli(["channels", "list"])).data.channels[0].name,
			"Changed by MCP",
		);
		await automation.close();
		automation = undefined;
		await assert.rejects(cli(["status"]), (error) => {
			assert.equal(error.code, 1);
			assert.equal(JSON.parse(error.stdout).error.code, "APP_UNAVAILABLE");
			return true;
		});
		await launcher.uninstall();
		console.log(
			"Packaged CLI, launcher, MCP stdio, shared state and revocation verified. Synthetic host; no native capture tested.",
		);
	} finally {
		await client?.close();
		await automation?.close();
		await host?.close();
		await fs.rm(directory, { recursive: true, force: true });
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
