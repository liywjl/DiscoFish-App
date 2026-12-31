import os from "node:os";

type Exec = typeof import("node:child_process").exec;

type MemoryPollingOptions = {
	intervalMs?: number;
	platform: NodeJS.Platform;
};

const DEFAULT_INTERVAL_MS = 5000;
const DEFAULT_MAC_PAGE_SIZE = 4096;
const AVAILABLE_PAGE_LABELS = [
	"Pages free:",
	"Pages inactive:",
	"Pages speculative:",
	"Pages purgeable:",
];

function readPageCount(line: string): number {
	const digits = line.split(":")[1]?.replace(/\./g, "").trim() ?? "";
	return Number.parseInt(digits, 10) || 0;
}

function isAvailablePageLine(line: string): boolean {
	return AVAILABLE_PAGE_LABELS.some((label) => line.startsWith(label));
}

export function readVmStatPages(vmStatOutput: string): number {
	return vmStatOutput
		.split("\n")
		.filter(isAvailablePageLine)
		.reduce((total, line) => total + readPageCount(line), 0);
}

function readMacPageSize(exec: Exec): Promise<number> {
	return new Promise((resolve) => {
		exec("sysctl -n hw.pagesize", (_error, stdout) => {
			resolve(
				Number.parseInt(String(stdout).trim(), 10) || DEFAULT_MAC_PAGE_SIZE,
			);
		});
	});
}

function sampleMacAvailableBytes(
	exec: Exec,
	pageSize: number,
	onUpdate: (bytes: number) => void,
) {
	exec("vm_stat", (error, stdout) => {
		if (error || !stdout) return;
		const availablePages = readVmStatPages(stdout);
		if (availablePages > 0) onUpdate(availablePages * pageSize);
	});
}

/**
 * Samples OS "free" memory every `intervalMs` and invokes `onUpdate(bytes)`.
 * On macOS uses `vm_stat` to include inactive/speculative/purgeable pages
 * (what Activity Monitor calls "available"); elsewhere uses `os.freemem()`.
 * Returns a stop function.
 */
export function startMemoryPolling(
	onUpdate: (bytes: number) => void,
	{ intervalMs = DEFAULT_INTERVAL_MS, platform }: MemoryPollingOptions,
): () => void {
	let interval: NodeJS.Timeout | undefined;
	let stopped = false;

	function poll(sample: () => void) {
		if (stopped) return;
		sample();
		interval = setInterval(sample, intervalMs);
	}

	async function pollMacAvailableMemory() {
		const { exec } = await import("node:child_process");
		const pageSize = await readMacPageSize(exec);
		poll(() => sampleMacAvailableBytes(exec, pageSize, onUpdate));
	}

	if (platform === "darwin") {
		void pollMacAvailableMemory();
	} else {
		interval = setInterval(() => onUpdate(os.freemem()), intervalMs);
	}

	return () => {
		stopped = true;
		if (interval) clearInterval(interval);
	};
}
