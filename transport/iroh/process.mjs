import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

const MAX_MESSAGE_BYTES = 65_536;
const MAX_PENDING_REQUESTS = 32;
const REQUEST_TIMEOUT_MS = 30_000;
const EXIT_GRACE_MS = 12_000;

const executableName =
	process.platform === "win32" ? "discofish-iroh.exe" : "discofish-iroh";

function stagedBinary(directory) {
	return path.join(
		directory,
		"iroh",
		`${process.platform}-${process.arch}`,
		executableName,
	);
}

function isExistingFile(candidate) {
	return !!candidate && fs.existsSync(candidate);
}

export function resolveIrohBinary(
	appDirectory,
	{ resourcesPath, isPackaged = false } = {},
) {
	const directories = [resourcesPath, path.join(appDirectory, "resources")];
	const developerOverride = isPackaged
		? undefined
		: process.env.DISCOFISH_IROH_BINARY;
	const candidates = [
		developerOverride,
		...directories.filter(Boolean).map(stagedBinary),
	];
	return candidates.find(isExistingFile) ?? null;
}

function parseResponse(line) {
	try {
		const response = JSON.parse(line);
		return typeof response === "object" ? response : null;
	} catch {
		return null;
	}
}

export class IrohProcess extends EventEmitter {
	child;
	exited;
	#pending = new Map();
	#nextId = 1;
	#closed = false;
	#closing;
	#buffer = "";

	constructor(executable) {
		super();
		this.child = spawn(executable, [], {
			stdio: ["pipe", "pipe", "pipe"],
			windowsHide: true,
		});
		this.exited = new Promise((resolve) => {
			this.child.once("exit", () => resolve());
			this.child.once("error", () => resolve());
		});
		this.child.stdout.setEncoding("utf8");
		this.child.stdout.on("data", (data) => this.#receive(data));
		// Drain diagnostics without exposing tickets or private configuration in app logs.
		this.child.stderr.resume();
		this.child.on("error", (error) => this.#fail(error));
		this.child.stdin.on("error", (error) => this.#fail(error));
		this.child.on("exit", (code, signal) =>
			this.#fail(new Error(`Iroh stopped (${code ?? signal})`)),
		);
	}

	#receive(data) {
		this.#buffer += data;
		if (Buffer.byteLength(this.#buffer) > MAX_MESSAGE_BYTES) {
			this.#fail(new Error("Iroh response exceeds limit"));
			return;
		}
		for (
			let newline = this.#buffer.indexOf("\n");
			newline >= 0;
			newline = this.#buffer.indexOf("\n")
		) {
			const line = this.#buffer.slice(0, newline);
			this.#buffer = this.#buffer.slice(newline + 1);
			this.#settle(line);
		}
	}

	#settle(line) {
		const response = parseResponse(line);
		if (!response) {
			this.#fail(new Error("Invalid Iroh response"));
			return;
		}
		const pending = this.#pending.get(response.id);
		if (!pending) return;
		this.#pending.delete(response.id);
		clearTimeout(pending.timer);
		if (response.error) pending.reject(new Error(response.error));
		else pending.resolve(response.result);
	}

	#fail(error) {
		const unexpected = !this.#closed;
		this.#closed = true;
		for (const pending of this.#pending.values()) {
			clearTimeout(pending.timer);
			pending.reject(error);
		}
		this.#pending.clear();
		const isChildRunning =
			this.child.exitCode === null && this.child.signalCode === null;
		if (isChildRunning) this.child.kill();
		if (unexpected) this.emit("stopped", error);
	}

	request(command, fields = {}) {
		if (this.#closed) return Promise.reject(new Error("Iroh bridge is closed"));
		if (this.#pending.size >= MAX_PENDING_REQUESTS)
			return Promise.reject(new Error("Too many pending Iroh commands"));
		const id = this.#nextId++;
		const message = `${JSON.stringify({ ...fields, id, command })}\n`;
		if (Buffer.byteLength(message) > MAX_MESSAGE_BYTES)
			return Promise.reject(new Error("Iroh command exceeds limit"));
		return new Promise((resolve, reject) => {
			const timer = setTimeout(
				() => this.#fail(new Error(`Iroh ${command} timed out`)),
				REQUEST_TIMEOUT_MS,
			);
			this.#pending.set(id, { resolve, reject, timer });
			this.child.stdin.write(message);
		});
	}

	close() {
		this.#closing ??= this.#shutDown();
		return this.#closing;
	}

	async #shutDown() {
		this.#closed = true;
		this.child.stdin.end();
		const timer = setTimeout(() => this.child.kill("SIGKILL"), EXIT_GRACE_MS);
		await this.exited;
		clearTimeout(timer);
	}
}
