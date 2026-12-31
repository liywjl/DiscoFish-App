import fs from "node:fs";
import path from "node:path";
import { IrohProcess } from "discofish-iroh-transport";
import type { IrohNetwork, IrohStatus } from "../../shared/iroh";
import { createSerialQueue } from "./serial-queue";

const STATS_POLL_MS = 1_000;

export class IrohHost {
	private process: IrohProcess | null = null;
	private poll?: ReturnType<typeof setInterval>;
	private readonly enqueue = createSerialQueue();
	private status: IrohStatus;
	private readonly settingsPath: string;

	constructor(
		private readonly options: {
			/** The loopback port the sidecar dials for each peer's stream. */
			port: () => number;
			configDirectory: string;
			executable: string | null;
			onError?: (message: string) => void;
		},
	) {
		this.settingsPath = path.join(options.configDirectory, "iroh.json");
		this.status = {
			available: !!options.executable,
			enabled: false,
			network: "direct",
			ticket: null,
			endpointId: null,
			connectedPeers: 0,
			directPeers: 0,
			relayedPeers: 0,
			error: null,
		};
	}
	getStatus(): IrohStatus {
		return { ...this.status };
	}
	private save(enabled: boolean, network: IrohNetwork) {
		fs.mkdirSync(this.options.configDirectory, { recursive: true });
		const temporary = `${this.settingsPath}.tmp`;
		fs.writeFileSync(temporary, JSON.stringify({ enabled, network }), {
			mode: 0o600,
		});
		fs.renameSync(temporary, this.settingsPath);
	}
	restore() {
		try {
			if (!fs.existsSync(this.settingsPath)) return;
			const settings = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
			if (
				settings.enabled === true &&
				["direct", "internet"].includes(settings.network)
			) {
				void this.enable(settings.network).catch(() => {});
			}
		} catch {
			this.reportFailure("Could not read Iroh settings");
		}
	}
	private reportFailure(message: string) {
		this.status.error = message;
		this.options.onError?.(message);
	}
	private async stop() {
		clearInterval(this.poll);
		const child = this.process;
		this.process = null;
		this.status = {
			...this.status,
			enabled: false,
			ticket: null,
			endpointId: null,
			connectedPeers: 0,
			directPeers: 0,
			relayedPeers: 0,
		};
		await child?.close();
	}
	private handleUnexpectedStop(child: IrohProcess) {
		if (this.process !== child) return;
		void this.stop();
		this.reportFailure("Iroh stopped. Enable it to reconnect.");
	}
	private async start(
		network: IrohNetwork,
		rotate = false,
	): Promise<IrohStatus> {
		if (!this.options.executable)
			throw new Error("Iroh is not included in this build");
		if (!["direct", "internet"].includes(network))
			throw new Error("Choose direct or internet mode");
		if (this.process && this.status.network === network && !rotate)
			return this.getStatus();
		await this.stop();
		const child = new IrohProcess(this.options.executable);
		child.on("stopped", () => this.handleUnexpectedStop(child));
		try {
			const response = await child.request("host", {
				port: this.options.port(),
				network,
				rotate,
				identityPath: path.join(
					this.options.configDirectory,
					"iroh-identity.json",
				),
			});
			this.save(true, network);
			this.process = child;
			this.status = {
				...this.status,
				enabled: true,
				network,
				ticket: String(response.ticket),
				endpointId: String(response.endpointId),
				error: null,
			};
			let busy = false;
			this.poll = setInterval(async () => {
				if (busy) return;
				busy = true;
				try {
					const result = await child.request("stats");
					if (this.process !== child) return;
					this.status.connectedPeers = Number(result.connectedPeers);
					this.status.directPeers = Number(result.directPeers);
					this.status.relayedPeers = Number(result.relayedPeers);
					if (typeof result.ticket === "string")
						this.status.ticket = result.ticket;
				} catch {
					this.handleUnexpectedStop(child);
				} finally {
					busy = false;
				}
			}, STATS_POLL_MS);
			return this.getStatus();
		} catch (error) {
			await child.close();
			this.reportFailure(
				error instanceof Error ? error.message : "Could not start Iroh",
			);
			throw error;
		}
	}
	enable(network: IrohNetwork): Promise<IrohStatus> {
		return this.enqueue(() => this.start(network));
	}
	disable(): Promise<IrohStatus> {
		return this.enqueue(async () => {
			await this.stop();
			this.save(false, this.status.network);
			this.status.error = null;
			return this.getStatus();
		});
	}
	reset(): Promise<IrohStatus> {
		return this.enqueue(async () => {
			if (!this.process)
				throw new Error("Enable Iroh before resetting its ticket");
			return this.start(this.status.network, true);
		});
	}
	close(): Promise<void> {
		return this.enqueue(() => this.stop());
	}
}
