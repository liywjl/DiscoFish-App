import path from "node:path";
import { startCliHost } from "./lib/cli-host";
import { CLI_HELP, parseCliOptions } from "./lib/cli-options";
import { ignoreClosedOutput } from "./lib/closed-output";
import { getLocalIP } from "./lib/server/network";

async function main() {
	ignoreClosedOutput(process.stdout);
	ignoreClosedOutput(process.stderr);
	const options = parseCliOptions(process.argv.slice(2));
	if (options.help) {
		console.log(CLI_HELP);
		return;
	}
	const controller = new AbortController();
	let session: Awaited<ReturnType<typeof startCliHost>> | undefined;
	let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
	let stopping = false;
	async function stop(exitCode: number) {
		if (stopping) return;
		stopping = true;
		process.exitCode = exitCode;
		shutdownTimer = setTimeout(() => process.exit(exitCode), 10000);
		shutdownTimer.unref();
		controller.abort();
		try {
			await session?.close();
		} catch (error) {
			console.error("[cli] shutdown failed:", error);
			process.exitCode = 1;
		} finally {
			if (session) {
				clearTimeout(shutdownTimer);
				removeSignals();
			}
		}
	}
	const onSignal = () => {
		void stop(0);
	};
	function removeSignals() {
		process.removeListener("SIGINT", onSignal);
		process.removeListener("SIGTERM", onSignal);
	}
	process.on("SIGINT", onSignal);
	process.on("SIGTERM", onSignal);
	try {
		session = await startCliHost(options, {
			appDirectory: path.resolve(__dirname, "../../.."),
			signal: controller.signal,
			onError: (message) => {
				console.error(`[cli] ${message}`);
				if (session) void stop(1);
			},
		});
		if (controller.signal.aborted) {
			await session.close();
			removeSignals();
			return;
		}
		if (options.listInputs) {
			for (const input of session.inputs)
				console.log(
					`${input.windowID}\t${input.ownerAppName} - ${input.title}`,
				);
			if (session.inputs.length === 0)
				console.log(
					"No capture sources available. Start an audio app and list again.",
				);
			await session.close();
			removeSignals();
			return;
		}
		console.log(`Hosting ${options.name}`);
		console.log(`Local listener: http://127.0.0.1:${options.port}/`);
		console.log(`LAN listener: http://${getLocalIP()}:${options.port}/`);
		if (session.pairingCode)
			console.log(`App pairing code: ${session.pairingCode}`);
		if (session.irohTicket) console.log(`Iroh ticket: ${session.irohTicket}`);
		console.log("Press Ctrl+C to stop.");
	} catch (error) {
		removeSignals();
		clearTimeout(shutdownTimer);
		if (!controller.signal.aborted) throw error;
	}
}

void main().catch((error: unknown) => {
	console.error(
		`[cli] ${error instanceof Error ? error.message : String(error)}`,
	);
	process.exitCode = 1;
});
