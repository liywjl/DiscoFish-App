import fs from "node:fs";
import path from "node:path";

export function writeSettingsFile(file: string, settings: unknown) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temporary = `${file}.tmp`;
	const descriptor = fs.openSync(temporary, "w", 0o600);
	try {
		fs.writeFileSync(descriptor, `${JSON.stringify(settings, null, "\t")}\n`);
		fs.fsyncSync(descriptor);
	} finally {
		fs.closeSync(descriptor);
	}
	fs.renameSync(temporary, file);
}
