import fs from "node:fs";
import path from "node:path";

export function resolveAppVersion(directory = __dirname): string {
	const envVer = process.env.APP_VERSION || process.env.ELECTRON_APP_VERSION;
	if (envVer) return envVer;

	let current = path.resolve(directory);
	while (true) {
		try {
			const raw = fs.readFileSync(path.join(current, "package.json"), "utf8");
			const json = JSON.parse(raw);
			const v = json?.version;
			if (
				json.name === "discofish-desktop" &&
				typeof v === "string" &&
				v.trim()
			)
				return v.trim();
		} catch {
			// Compiled and packaged servers have different depths below the manifest.
		}
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return "0.0.0";
}
