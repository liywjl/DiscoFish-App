import fs from "node:fs";
import path from "node:path";
import { resolveIrohBinary } from "discofish-iroh-transport";
import { generateControlToken } from "../../server/http/control-auth";
import { appSource, appStreamId } from "../../shared/channel-input";
import type { CapturableApp } from "../../shared/recorder-messages";
import { createHostApiClient } from "../automation/host-api-client";
import { createHostRuntime } from "../host-runtime";
import {
	createRecorder,
	type Recorder,
	type RecorderOptions,
} from "../recorders";
import { resolveMacRecorderPath } from "../recorders/mac-recorder";
import type { CliOptions } from "./cli-options";
import { waitUntil } from "./wait-until";

const RECORDER_CONNECT_TIMEOUT_MS = 10_000;
const SOURCE_REGISTER_TIMEOUT_MS = 10_000;
const CLI_CHANNEL_ID = "cli";

interface CliHostDependencies {
	appDirectory: string;
	signal?: AbortSignal;
	onError?: (message: string) => void;
	createRecorder?: (options: RecorderOptions) => Recorder;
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

function createHeadlessRecorder(
	options: CliOptions,
	dependencies: CliHostDependencies,
	controlToken: string,
): Recorder {
	const create = dependencies.createRecorder ?? createRecorder;
	const recorder = create({
		serverPort: options.port,
		controlToken,
		helperPath: options.helperPath,
		defaultHelperPath: () =>
			resolveMacRecorderPath({ appPath: dependencies.appDirectory }),
	});
	if (!recorder.capabilities.headless) {
		throw new Error(
			"Headless capture supports Linux and macOS. Windows capture currently requires the desktop app.",
		);
	}
	return recorder;
}

function findSource(apps: CapturableApp[], sourceId: number | undefined) {
	const source = apps.find((input) => input.id === sourceId);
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
	const recorder = createHeadlessRecorder(options, dependencies, controlToken);
	let recorderError: Error | undefined;
	let closeRequested = false;
	const reportError = (message: string) => dependencies.onError?.(message);
	const failRecorder = (message: string) => {
		recorderError = new Error(message);
	};
	recorder.on("error", failRecorder);
	recorder.on("crashed", failRecorder);
	// A slow step below can outlast the CLI's shutdown deadline, and recorders
	// must not outlive this process.
	signal?.addEventListener("abort", () => recorder.stop(), { once: true });

	const runtime = createHostRuntime({
		port: options.port,
		controlToken,
		configDirectory: options.configDirectory,
		recorder,
		p2p: options.p2p,
		iroh: options.iroh ? { executable: resolveIrohBinary(appDirectory) } : null,
		rendererDirectory,
		onError: (_code, message) => reportError(message),
		onRecorderDisconnected: handleRecorderDisconnect,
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

	function handleRecorderDisconnect() {
		if (closeRequested) return;
		const message =
			"Audio capture helper disconnected. Restart the host to resume capture.";
		failRecorder(message);
		reportError(message);
		void close().catch((error: unknown) => {
			reportError(error instanceof Error ? error.message : String(error));
		});
	}

	function throwIfCaptureFailed() {
		if (recorderError) throw recorderError;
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

	async function hostSource(apps: CapturableApp[]) {
		const source = findSource(apps, options.sourceId);
		const streamId = appStreamId(source);
		await request("channel-command", {
			action: "create",
			id: CLI_CHANNEL_ID,
			name: options.name,
		});
		await request("start-capture", {
			channelId: CLI_CHANNEL_ID,
			source: appSource(source),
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
		if (!recorder.start())
			throw recorderError ?? new Error("Could not start the capture helper.");
		await waitForCapture(
			() => runtime.server.state.recorderConnected,
			RECORDER_CONNECT_TIMEOUT_MS,
			"Capture helper did not connect. Check platform tools and permissions.",
		);
		const { apps } = await request<{ apps: CapturableApp[] }>("apps");
		if (!options.listInputs) await hostSource(apps);
		const pairing = await runtime.p2p?.enableHost();
		const irohStatus = options.iroh
			? await runtime.iroh?.enable(options.iroh)
			: undefined;
		return {
			server: runtime.server,
			inputs: apps,
			pairingCode: pairing?.host.pairingCode,
			irohTicket: irohStatus?.ticket,
			close,
		};
	} catch (error) {
		await close();
		throw recorderError ?? error;
	}
}
