import { EventEmitter } from "node:events";
import { WebSocket } from "ws";
import { RECORDER_REPLACED_CLOSE_CODE } from "../../../server/recorder/recorder-connection";
import { audioInputUrl } from "../../../shared/loopback";
import {
	type RecorderInstruction,
	type RecorderRequest,
	recorderInstruction,
	recorderRequest,
} from "../../../shared/recorder-messages";
import type { Recorder, RecorderEvents } from "../recorder";
import { LinuxCaptures } from "./captures";
import {
	checkPipeWireTools,
	MINIMUM_PIPEWIRE_VERSION,
	recorderOutputArgs,
} from "./pipewire";

const RECONNECT_DELAY_MS = 2_000;

function parseMessage(raw: string): Record<string, unknown> | null {
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

/**
 * Linux counterpart to MacRecorder. Rather than a separate binary, this runs
 * in-process and connects to the audio server as a WebSocket client, speaking
 * the same protocol the Swift recorder does, so the server is unchanged.
 */
export class LinuxRecorder
	extends EventEmitter<RecorderEvents>
	implements Recorder
{
	readonly capabilities = {
		sourceKinds: ["apps"],
		macosPermissions: false,
		headless: true,
	} as const;
	private readonly serverPort: number;
	private readonly controlToken: string;
	private readonly captures = new LinuxCaptures({
		send: (event) => this.send(event),
		sendFrame: (frame) => this.sendFrame(frame),
		onError: (message) => this.emit("error", message),
	});
	private ws: WebSocket | null = null;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private stopped = false;
	private wasReplaced = false;
	private toolsAvailable = false;
	/**
	 * connect() awaits the tools check before assigning `ws`, so without this
	 * flag two calls arriving in that window would each open a socket, and every
	 * capture would run twice.
	 */
	private connecting = false;

	constructor({
		serverPort,
		controlToken,
	}: {
		serverPort: number;
		controlToken: string;
	}) {
		super();
		this.serverPort = serverPort;
		this.controlToken = controlToken;
	}

	get isRunning(): boolean {
		return (
			this.wasReplaced ||
			this.connecting ||
			this.reconnectTimer !== null ||
			(this.ws !== null &&
				(this.ws.readyState === WebSocket.OPEN ||
					this.ws.readyState === WebSocket.CONNECTING))
		);
	}

	start(): boolean {
		if (this.isRunning) return true;
		this.stopped = false;
		this.openConnection();
		return true;
	}

	stop(): void {
		this.wasReplaced = false;
		this.stopped = true;
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		this.captures.stopAll();
		if (this.ws) {
			this.ws.removeAllListeners();
			// Closing mid-handshake emits an error, which is fatal with no listener.
			this.ws.on("error", () => undefined);
			this.ws.close();
			this.ws = null;
		}
	}

	private openConnection(): void {
		this.connecting = true;
		void this.connect().finally(() => {
			this.connecting = false;
		});
	}

	private async connect(): Promise<void> {
		if (this.stopped) return;
		if (!(await this.ensurePipeWireTools())) return;
		if (this.stopped) return;

		const url = audioInputUrl(this.serverPort, this.controlToken);
		console.log("[linux] connecting to audio server");
		const ws = new WebSocket(url);
		this.ws = ws;

		ws.on("open", () => {
			console.log("[linux] connected to audio server");
		});

		ws.on("message", (data) => {
			void this.handleMessage(data.toString());
		});

		ws.on("error", (err) => {
			console.warn("[linux] socket error:", err.message);
		});

		ws.on("close", (code) => {
			if (this.ws !== ws) return;
			this.ws = null;
			if (this.stopped) return;
			this.captures.stopAll();
			// Reconnecting would displace the helper that replaced this one, and each
			// would keep replacing the other.
			if (code === RECORDER_REPLACED_CLOSE_CODE) {
				console.log("[linux] replaced by a newer helper");
				this.wasReplaced = true;
				return;
			}
			console.log("[linux] disconnected, reconnecting shortly");
			this.scheduleReconnect();
		});
	}

	private async ensurePipeWireTools(): Promise<boolean> {
		if (this.toolsAvailable) return true;
		const { ok, missing } = await checkPipeWireTools();
		if (!ok) {
			this.reportUnusable(
				`Missing PipeWire tools: ${missing.join(", ")}. ` +
					"Install the pipewire-utils (or pipewire-bin) package to capture audio.",
			);
			return false;
		}
		const outputArgs = await recorderOutputArgs();
		if (!outputArgs) {
			this.reportUnusable(
				`Capturing audio needs PipeWire ${MINIMUM_PIPEWIRE_VERSION} or newer.`,
			);
			return false;
		}
		this.captures.recorderOutputArgs = outputArgs;
		this.toolsAvailable = true;
		return true;
	}

	private reportUnusable(message: string): void {
		console.error(`[linux] ${message}`);
		this.emit("error", message);
	}

	private scheduleReconnect(): void {
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			this.openConnection();
		}, RECONNECT_DELAY_MS);
	}

	private send(message: object): void {
		if (this.ws?.readyState === WebSocket.OPEN) {
			this.ws.send(JSON.stringify(message));
		}
	}

	private sendFrame(frame: Buffer): void {
		if (this.ws?.readyState === WebSocket.OPEN) {
			this.ws.send(frame);
		}
	}

	private async handleMessage(raw: string): Promise<void> {
		const message = parseMessage(raw);
		const instruction = recorderInstruction.safeParse(message).data;
		if (instruction) return this.follow(instruction);
		const request = recorderRequest.safeParse(message).data;
		if (request) await this.answer(request, message?.requestId);
	}

	private async follow(instruction: RecorderInstruction): Promise<void> {
		if (instruction.type === "stop_capture") {
			this.captures.stop(instruction.streamId);
			return;
		}
		await this.captures.placeInputs(instruction.channels);
	}

	private async answer(
		request: RecorderRequest,
		requestId: unknown,
	): Promise<void> {
		try {
			const answer = await this.carryOut(request);
			this.send({ type: "answer", requestId, ...answer });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[linux] ${request.type} failed: ${message}`);
			this.send({
				type: "answer",
				requestId,
				code: "capture_failed",
				error: message,
			});
		}
	}

	private async carryOut(request: RecorderRequest): Promise<object> {
		if (request.type === "list_apps") {
			return { apps: await this.captures.listInputs() };
		}
		if (request.type === "start_capture" && request.source.kind === "app") {
			const { id, appName } = request.source;
			return { streamId: await this.captures.start(id, appName) };
		}
		throw new Error("Linux can only capture apps and system audio.");
	}
}
