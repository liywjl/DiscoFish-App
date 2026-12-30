import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const appRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
);
const appBundle = process.argv[2];

if (process.env.EAS_BUILD_PLATFORM !== "android" || appBundle) {
	const bareKitRoot = path.dirname(
		require.resolve("react-native-bare-kit/package.json"),
	);
	const addons = fs
		.readdirSync(path.join(bareKitRoot, "ios/addons"))
		.filter((name) => name.endsWith(".xcframework"))
		.map((name) => name.replace(/\.xcframework$/, ""));

	if (!addons.length)
		throw new Error(
			"No iOS native addons generated. Run npm run postinstall before pod install.",
		);

	const embedScript = appBundle
		? ""
		: fs
				.readFileSync(
					path.join(
						appRoot,
						"ios/Pods/Target Support Files/Pods-DiscoFish/Pods-DiscoFish-frameworks.sh",
					),
					"utf8",
				)
				.match(
					/if \[\[ "\$CONFIGURATION" == "Release" \]\]; then([\s\S]*?)\nfi/,
				)?.[1] || "";
	const missing = addons.filter((name) =>
		appBundle
			? !fs.existsSync(
					path.join(appBundle, "Frameworks", `${name}.framework`, name),
				)
			: !embedScript.includes(`/react-native-bare-kit/${name}.framework"`),
	);

	if (missing.length) {
		throw new Error(
			`iOS build is missing native addons: ${missing.join(", ")}. Generate addons before pod install, then reinstall pods.`,
		);
	}
	console.log(
		`Verified ${addons.length} iOS native addons in ${appBundle || "CocoaPods embed configuration"}`,
	);
}
