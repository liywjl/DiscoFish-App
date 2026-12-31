import { parseArgs } from "node:util";
import { resolveAppVersion } from "../../server/monitoring/app-version";
import { ignoreClosedOutput } from "../cli/closed-output";
import {
	type CommandRequest,
	type CommandResult,
	commands,
	failure,
	parseCommand,
} from "./commands";
import { callAutomation, defaultConnectionPath } from "./connection";

export function commandHelp() {
	return `DiscoFish command line\n\nOpen the desktop app and enable Command line & automation in Settings.\n\n${Object.entries(
		commands,
	)
		.map(([name, command]) => {
			const flags = Object.entries(command.schema.shape)
				.map(([key, schema]) =>
					schema.isOptional() ? `[--${key} VALUE]` : `--${key} VALUE`,
				)
				.join(" ");
			return `  discofish ${name.replaceAll(".", " ")} ${flags}\n    ${command.description}`;
		})
		.join(
			"\n\n",
		)}\n\n  discofish mcp                   Serve MCP over stdio\n  --json                          Versioned JSON output\n  --connection PATH               Override local discovery file\n  --help                          Show this help\n  --version                       Show automation protocol version\n\nExample: discofish channels create --id dance --name 'Dance floor' --json\n`;
}

export async function runAutomationCli(
	argv: string[],
	write: (text: string) => void = (text) => process.stdout.write(text),
	call: (
		request: CommandRequest,
		connection: string,
	) => Promise<CommandResult> = callAutomation,
	onMcpInputEnd?: () => void,
): Promise<number | "mcp"> {
	ignoreClosedOutput(process.stdout);
	ignoreClosedOutput(process.stderr);
	let json = argv.includes("--json");
	try {
		const { values, positionals } = parseArgs({
			args: argv,
			allowPositionals: true,
			options: {
				json: { type: "boolean" },
				help: { type: "boolean", short: "h" },
				version: { type: "boolean" },
				connection: { type: "string" },
				id: { type: "string" },
				name: { type: "string" },
				channel: { type: "string" },
				source: { type: "string" },
				stream: { type: "string" },
				kind: { type: "string" },
				microphone: { type: "string" },
				device: { type: "string" },
				input: { type: "string" },
			},
		});
		json = values.json ?? false;
		if (values.version) {
			write(`DiscoFish ${resolveAppVersion()} (automation protocol 1)\n`);
			return 0;
		}
		if (values.help || positionals.length === 0) {
			write(commandHelp());
			return 0;
		}
		const connection = values.connection ?? defaultConnectionPath();
		if (positionals.length === 1 && positionals[0] === "mcp") {
			const { serveMcp } = await import("./mcp");
			await serveMcp((request) => call(request, connection), {
				onInputEnd: onMcpInputEnd,
			});
			return "mcp";
		}
		const args = Object.fromEntries(
			Object.entries(values).filter(
				([key]) => !["json", "help", "version", "connection"].includes(key),
			),
		);
		const request = parseCommand({ command: positionals.join("."), args });
		const result = await call(request, connection);
		writeResult(result, json, write);
		return result.ok ? 0 : 1;
	} catch (error) {
		writeResult(failure(error), json, write);
		return 1;
	}
}
function writeResult(
	result: CommandResult,
	json: boolean,
	write: (text: string) => void,
) {
	if (json) {
		write(`${JSON.stringify(result)}\n`);
		return;
	}
	if (!result.ok) {
		process.stderr.write(`${result.error.code}: ${result.error.message}\n`);
		return;
	}
	write(`${JSON.stringify(result.data, null, 2)}\n`);
}
