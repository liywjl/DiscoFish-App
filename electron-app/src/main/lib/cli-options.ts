import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_HOST_PORT } from "../../shared/ports";

export const CLI_HELP = `Discofish terminal host (source checkout)

Usage: pnpm host -- --list-inputs
       pnpm host -- --source ID [options]

  --list-inputs       List available capture source IDs and exit
  --source ID         Capture one source from --list-inputs
  --name NAME         Channel name (default: Channel 1)
  --port PORT         Listening port (default: ${DEFAULT_HOST_PORT})
  --p2p               Enable internet listening and print an app pairing code
  --iroh MODE         Enable Iroh (direct LAN or internet with relay fallback)
  --config-dir PATH   P2P identity directory (default: ~/.discofish-cli)
  --helper-path PATH  macOS AudioCapture executable override
  --help              Show this help

Linux requires PipeWire tools and an active user session. macOS requires the
Swift capture helper and audio capture permission. Windows headless capture
is not supported. Quit the desktop host or choose a different port.
`;

export interface CliOptions {
	help: boolean;
	listInputs: boolean;
	sourceId?: number;
	name: string;
	port: number;
	p2p: boolean;
	iroh?: "direct" | "internet";
	configDirectory: string;
	helperPath?: string;
}

function integerOption(value: string, name: string, maximum: number): number {
	const parsed = Number(value);
	if (
		!/^\d+$/.test(value) ||
		!Number.isSafeInteger(parsed) ||
		parsed < 1 ||
		parsed > maximum
	) {
		throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
	}
	return parsed;
}

export function parseCliOptions(args: string[]): CliOptions {
	const { values } = parseArgs({
		args: args[0] === "--" ? args.slice(1) : args,
		options: {
			help: { type: "boolean", short: "h", default: false },
			"list-inputs": { type: "boolean", default: false },
			source: { type: "string" },
			name: { type: "string", default: "Channel 1" },
			port: { type: "string", default: String(DEFAULT_HOST_PORT) },
			p2p: { type: "boolean", default: false },
			iroh: { type: "string" },
			"config-dir": {
				type: "string",
				default: path.join(os.homedir(), ".discofish-cli"),
			},
			"helper-path": { type: "string" },
		},
	});
	if (
		values.iroh !== undefined &&
		values.iroh !== "direct" &&
		values.iroh !== "internet"
	) {
		throw new Error("--iroh must be direct or internet.");
	}
	const name = values.name.trim();
	if (!name) throw new Error("Channel name cannot be empty.");
	if (!values.help && !values["list-inputs"] && values.source === undefined) {
		throw new Error(
			"Choose --source ID or --list-inputs. Use --help for usage.",
		);
	}
	if (
		values["list-inputs"] &&
		(values.source !== undefined || values.p2p || values.iroh)
	) {
		throw new Error("Use --list-inputs separately from --source and --p2p.");
	}
	return {
		help: values.help,
		listInputs: values["list-inputs"],
		sourceId:
			values.source === undefined
				? undefined
				: integerOption(values.source, "Source ID", 0xffffffff),
		name,
		port: integerOption(values.port, "Port", 65535),
		p2p: values.p2p,
		iroh: values.iroh,
		configDirectory: path.resolve(values["config-dir"]),
		helperPath: values["helper-path"]
			? path.resolve(values["helper-path"])
			: undefined,
	};
}
