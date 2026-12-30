import fs from "node:fs";

export function shareOutputFolders(outputPaths: string[]) {
	for (const output of outputPaths) fs.chmodSync(output, 0o755);
}
