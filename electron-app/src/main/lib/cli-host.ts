import fs from "node:fs";
import path from "node:path";
import { resolveIrohBinary } from "discofish-iroh-transport";
import type { WindowInfo } from "../../shared/host-payloads";
import {
	type CaptureBackend,
	type CaptureBackendOptions,
	createCaptureBackend,
} from "./capture";
import type { CliOptions } from "./cli-options";
import { createHostApiClient } from "./host-api-client";
import { createHostRuntime } from "./host-runtime";
import { generateControlToken } from "./server/control-auth";
import { resolveSwiftHelperPath } from "./swiftHelper";
import { waitUntil } from "./wait-until";

const HELPER_CONNECT_TIMEOUT_MS = 10_000;
const SOURCE_REGISTER_TIMEOUT_MS = 10_000;
const CLI_CHANNEL_ID = "cli";

interface CliHostDependencies {
	appDirectory: string;
	signal?: AbortSignal;
	onError?: (message: string) => void;
	createCapture?: (options: CaptureBackendOptions) => CaptureBackend;
}

function assertListenerBuilt(options: CliOptions, rendererDirectory: string) {
	const isListenerBuilt = fs.existsSync(
		path.join(rendererDirectory, "index.html"),
	);
	if (options.listInputs || isListenerBuilt) return;
	throw new Error(
		"Listener build missing. Run pnpm host to build the checkout before hosting.",
	);
}

function createHeadlessCapture(
	options: CliOptions,
	dependencies: CliHostDependencies,
	controlToken: string,
): CaptureBackend {
	const createCapture = dependencies.createCapture ?? createCaptureBackend;
	const capture = createCapture({
		serverPort: options.port,
		controlToken,
		helperPath: options.helperPath,
		defaultHelperPath: () =>
			resolveSwiftHelperPath({ appPath: dependencies.appDirectory }),
	});
	if (!capture.capabilities.headless) {
		throw new Error(
			"Headless capture supports Linux and macOS. Windows capture currently requires the desktop app.",
		);
	}
	return capture;
}

function findSource(windows: WindowInfo[], sourceId: number | undefined) {
	const source = windows.find((input) => input.windowID === sourceId);
	if (!source) {
		throw new Error(
			`Source ${sourceId} is unavailable. Run --list-inputs again.`,
		);
	}
	return source;
}

export async function startCliHost(
	options: CliOptions,
	dependencies: CliHostDependencies,
) {
	const { appDirectory, signal } = dependencies;
	const rendererDirectory = path.join(
		appDirectory,
		".vite",
		"renderer",
		"main_window",
	);
	assertListenerBuilt(options, rendererDirectory);
	const controlToken = generateControlToken();
	const capture = createHeadlessCapture(options, dependencies, controlToken);
	let helperError: Error | undefined;
	let closeRequested = false;
	const reportError = (message: string) => dependencies.onError?.(message);
	const failCapture = (message: string) => {
		helperError = new Error(message);
	};
	capture.on("error", failCapture);
	capture.on("crashed", failCapture);
	// A slow step below can outlast the CLI's shutdown deadline, and recorders
	// must not outlive this process.
	signal?.addEventListener("abort", () => capture.stop(), { once: true });

	const runtime = createHostRuntime({
		port: options.port,
		controlToken,
		configDirectory: options.configDirectory,
		capture,
		p2p: options.p2p,
		iroh: options.iroh ? { executable: resolveIrohBinary(appDirectory) } : null,
		rendererDirectory,
		onError: (_code, message) => reportError(message),
		onHelperDisconnected: handleHelperDisconnect,
	});
	const hostApi = createHostApiClient({
		port: options.port,
		controlToken,
		signal,
	});

	function close(): Promise<void> {
		closeRequested = true;
		return runtime.close();
	}

	function handleHelperDisconnect() {
		if (closeRequested) return;
		const message =
			"Audio capture helper disconnected. Restart the host to resume capture.";
		failCapture(message);
		reportError(message);
		void close().catch((error: unknown) => {
			reportError(error instanceof Error ? error.message : String(error));
		});
	}

	function throwIfCaptureFailed() {
		if (helperError) throw helperError;
	}

	async function request<T>(endpoint: string, body?: unknown): Promise<T> {
		signal?.throwIfAborted();
		throwIfCaptureFailed();
		const result = await hostApi<T>(endpoint, body);
		throwIfCaptureFailed();
		return result;
	}

	function waitForCapture(
		isReady: () => boolean,
		timeoutMs: number,
		timeoutMessage: string,
	) {
		const isReadyUnlessFailed = () => {
			throwIfCaptureFailed();
			return isReady();
		};
		return waitUntil(isReadyUnlessFailed, timeoutMs, timeoutMessage, signal);
	}

	async function hostSource(windows: WindowInfo[]) {
		const source = findSource(windows, options.sourceId);
		const streamId = `window_${source.windowID}`;
		await request("channels", {
			channels: [
				{
					id: CLI_CHANNEL_ID,
					name: options.name,
					inputs: [`${source.ownerAppName} - ${source.title}`],
					streamIds: [streamId],
				},
			],
		});
		await request("start-window", {
			...source,
			windowTitle: source.title,
			channelId: CLI_CHANNEL_ID,
		});
		await waitForCapture(
			() => runtime.server.state.streams.has(streamId),
			SOURCE_REGISTER_TIMEOUT_MS,
			"Capture source did not register. List inputs again and check capture permissions.",
		);
	}

	try {
		await runtime.server.ready;
		signal?.throwIfAborted();
		if (!capture.start())
			throw helperError ?? new Error("Could not start the capture helper.");
		await waitForCapture(
			() => runtime.server.state.helperConnected,
			HELPER_CONNECT_TIMEOUT_MS,
			"Capture helper did not connect. Check platform tools and permissions.",
		);
		const { windows } = await request<{ windows: WindowInfo[] }>("windows");
		if (!options.listInputs) await hostSource(windows);
		const pairing = await runtime.p2p?.enableHost();
		const irohStatus = options.iroh
			? await runtime.iroh?.enable(options.iroh)
			: undefined;
		return {
			server: runtime.server,
			inputs: windows,
			pairingCode: pairing?.host.pairingCode,
			irohTicket: irohStatus?.ticket,
			close,
		};
	} catch (error) {
		await close();
		throw helperError ?? error;
	}
}
