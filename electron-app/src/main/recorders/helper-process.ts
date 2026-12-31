import { EventEmitter } from "node:events";
import type {
	CaptureBackend,
	CaptureBackendEvents,
	CaptureCapabilities,
} from "./backend";

type HelperProcess = {
	readonly isRunning: boolean;
	start(): boolean;
	stop(): void;
};

export abstract class HelperCaptureBackend<Helper extends HelperProcess>
	extends EventEmitter<CaptureBackendEvents>
	implements CaptureBackend
{
	abstract readonly capabilities: CaptureCapabilities;

	constructor(protected readonly helper: Helper) {
		super();
	}

	get isRunning(): boolean {
		return this.helper.isRunning;
	}

	start(): boolean {
		return this.helper.start();
	}

	stop(): void {
		this.helper.stop();
	}

	prepareDesktopSession(): void {}
}
