import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";

export type IrohBinaryLocation = {
	resourcesPath?: string;
	isPackaged?: boolean;
};

export function resolveIrohBinary(
	appDirectory: string,
	location?: IrohBinaryLocation,
): string | null;

export type IrohProcessEvents = {
	stopped: [error: Error];
};

export class IrohProcess extends EventEmitter<IrohProcessEvents> {
	readonly child: ChildProcessWithoutNullStreams;
	readonly exited: Promise<void>;
	constructor(executable: string);
	request(
		command: string,
		fields?: Record<string, unknown>,
	): Promise<Record<string, unknown>>;
	close(): Promise<void>;
}
