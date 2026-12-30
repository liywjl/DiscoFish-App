import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import link from "bare-link";

const require = createRequire(import.meta.url);
const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const bareKitRoot = path.dirname(
	require.resolve("react-native-bare-kit/package.json"),
);

const targets = [
	{
		hosts: ["ios-arm64", "ios-arm64-simulator", "ios-x64-simulator"],
		out: path.join(bareKitRoot, "ios", "addons"),
	},
	{
		hosts: ["android-arm64", "android-arm", "android-ia32", "android-x64"],
		out: path.join(bareKitRoot, "android", "src", "main", "addons"),
	},
];

for (const { hosts, out } of targets) {
	for await (const resource of link(appRoot, { hosts, out })) {
		console.log("Wrote", resource);
	}
}
