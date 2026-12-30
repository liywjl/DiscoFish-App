import fs from "node:fs";
import { parseArgs } from "node:util";
import { IrohBridge } from "../adapter.mjs";

async function main() {
	const { values } = parseArgs({
		options: {
			"ticket-file": { type: "string" },
			network: { type: "string", default: "direct" },
			"relay-only": { type: "boolean", default: false },
		},
	});
	if (
		!values["ticket-file"] ||
		!["direct", "internet"].includes(values.network)
	) {
		throw new Error(
			"Use --ticket-file PATH --network direct|internet [--relay-only]. Keep the ticket file private.",
		);
	}
	const ticket = fs.readFileSync(values["ticket-file"], "utf8").trim();
	const bridge = new IrohBridge();
	bridge.on("stopped", () => {
		process.exitCode = 1;
	});
	let stopping;
	const stop = () => {
		stopping ??= bridge.close();
		return stopping;
	};
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	try {
		const client = await bridge.client(ticket, {
			network: values.network,
			relayOnly: values["relay-only"],
		});
		console.log(
			`Open http://127.0.0.1:${client.port}/ to listen. Ctrl+C stops the tunnel.`,
		);
		await bridge.exited;
	} finally {
		await stop();
	}
}
main().catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});
