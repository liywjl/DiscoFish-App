import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const defaultBuildRoot = fileURLToPath(
	new URL("../../electron-app/dist/main", import.meta.url),
);
const buildRoot = path.resolve(
	process.env.DISCOFISH_HOST_BUILD_ROOT ?? defaultBuildRoot,
);

export const requireHostBuild = (modulePath) =>
	require(path.join(buildRoot, modulePath));

export function loadAudioProcessor() {
	const processor = process.env.DISCOFISH_AUDIO_PROCESSOR;
	return processor ? require(path.resolve(processor)) : undefined;
}
