import fs from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { encodeControlMessage } from "../../../shared/listener-messages";

function readAnimatedThemes(file?: string): boolean {
	if (!file) return false;
	try {
		return JSON.parse(fs.readFileSync(file, "utf8")).animatedThemes === true;
	} catch {
		return false;
	}
}

async function saveAnimatedThemes(file: string | undefined, enabled: boolean) {
	if (!file) return;
	await mkdir(path.dirname(file), { recursive: true });
	const temporary = `${file}.tmp`;
	await writeFile(temporary, JSON.stringify({ animatedThemes: enabled }), {
		mode: 0o600,
	});
	await rename(temporary, file);
}

export class ListenerSettings {
	private animatedThemes: boolean;
	private pendingWrite: Promise<void> = Promise.resolve();

	constructor(private readonly file: string | undefined) {
		this.animatedThemes = readAnimatedThemes(file);
	}

	get message(): string {
		return encodeControlMessage({
			type: "listener_settings",
			animatedThemes: this.animatedThemes,
		});
	}

	get current() {
		return { animatedThemes: this.animatedThemes };
	}

	async setAnimatedThemes(enabled: boolean) {
		const write = this.pendingWrite.then(() =>
			saveAnimatedThemes(this.file, enabled),
		);
		this.pendingWrite = write.catch(() => {});
		await write;
		this.animatedThemes = enabled;
	}
}
