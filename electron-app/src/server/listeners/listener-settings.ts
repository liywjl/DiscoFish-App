import fs from "node:fs";
import { encodeControlMessage } from "../../shared/listener-messages";
import { writeSettingsFile } from "../settings-file";

function readAnimatedThemes(file?: string): boolean {
	if (!file) return false;
	try {
		return JSON.parse(fs.readFileSync(file, "utf8")).animatedThemes === true;
	} catch {
		return false;
	}
}

export class ListenerSettings {
	private animatedThemes: boolean;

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

	setAnimatedThemes(enabled: boolean) {
		if (this.file) writeSettingsFile(this.file, { animatedThemes: enabled });
		this.animatedThemes = enabled;
	}
}
