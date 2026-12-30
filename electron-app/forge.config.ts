import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { MakerDMG } from "@electron-forge/maker-dmg";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { VitePlugin } from "@electron-forge/plugin-vite";
import type { ForgeConfig } from "@electron-forge/shared-types";
import { shareOutputFolders } from "./src/build/output-permissions";

const { stageRuntime } = require("./scripts/stage-runtime.cjs");
const macSignature = require("./scripts/finalize-mac-signature.cjs");

const { CSC_NAME, APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID } =
	process.env;
const shouldSign = Boolean(CSC_NAME);
const shouldNotarize = Boolean(
	shouldSign && APPLE_ID && APPLE_APP_SPECIFIC_PASSWORD && APPLE_TEAM_ID,
);

const bundledFiles = [
	"./resources/logo.png",
	"../LICENSE",
	"../NOTICE",
	"../APP-STORE-EXCEPTION.md",
];

const config: ForgeConfig = {
	hooks: {
		packageAfterCopy: async (_config, buildPath) => {
			stageRuntime(__dirname, buildPath);
		},
		postPackage: async (_config, { platform, arch, outputPaths }) => {
			if (platform === "linux") shareOutputFolders(outputPaths);
			if (platform !== "darwin") return;
			for (const output of outputPaths) {
				const appPath = path.join(output, "DiscoFish.app");
				macSignature.finalizeMacSignature(
					appPath,
					Boolean(_config.packagerConfig?.osxSign),
				);
				execFileSync(
					process.execPath,
					[
						path.join(__dirname, "scripts/verify-mac-architecture.cjs"),
						appPath,
						arch,
					],
					{ stdio: "inherit" },
				);
			}
		},
		preMake: async () => {
			if (process.platform === "darwin") {
				const buildEnv = { ...process.env };
				for (const key of [
					"APPLE_ID",
					"APPLE_APP_SPECIFIC_PASSWORD",
					"APPLE_TEAM_ID",
					"CSC_NAME",
				])
					delete buildEnv[key];
				// DMG maker addons run under host Node, not Electron. Their npm
				// packages have binding.gyp but no install lifecycle script.
				const sdk = execFileSync("xcrun", ["--show-sdk-path"], {
					encoding: "utf8",
				}).trim();
				for (const name of ["macos-alias", "fs-xattr"]) {
					execFileSync(
						process.execPath,
						[
							require.resolve("@electron/node-gyp/bin/node-gyp.js"),
							"rebuild",
							"--directory",
							path.dirname(require.resolve(`${name}/package.json`)),
						],
						{
							stdio: "inherit",
							env: {
								...buildEnv,
								// This node-gyp version logs its environment despite log-level flags.
								NODE_GYP_NULL_LOGGER: "1",
								CXXFLAGS: `${process.env.CXXFLAGS || ""} -isysroot "${sdk}" -I"${sdk}/usr/include/c++/v1"`,
							},
						},
					);
				}
			}
		},
		preStart: async () => {
			if (process.platform === "darwin") {
				execFileSync(
					"bash",
					[path.join(__dirname, "swift-helper/build.sh"), process.arch],
					{ stdio: "inherit" },
				);
			}
		},
		prePackage: async (_config, platform, arch) => {
			if (platform === "darwin" && process.platform !== "darwin") {
				throw new Error(
					"macOS packaging requires a Mac with Xcode to build and verify the capture helper.",
				);
			}
			_config.packagerConfig ??= {};
			_config.packagerConfig.extraResource = [...bundledFiles];
			const irohDirectory = path.join(
				__dirname,
				"resources/iroh",
				`${platform}-${arch}`,
			);
			if (fs.existsSync(irohDirectory)) {
				const built = JSON.parse(
					fs.readFileSync(path.join(irohDirectory, "build.json"), "utf8"),
				);
				if (built.platform !== platform || built.arch !== arch)
					throw new Error("Iroh binary target mismatch");
				_config.packagerConfig.extraResource.push("./resources/iroh");
			}
			if (platform === "darwin") {
				_config.packagerConfig.extraResource.push(
					"./swift-helper/AudioCapture",
				);
				execFileSync(
					"bash",
					[path.join(__dirname, "swift-helper/build.sh"), arch],
					{ stdio: "inherit" },
				);
			}
		},
	},
	packagerConfig: {
		asar: { unpack: "**/*.{node,dylib}" },
		icon: "./resources/logo",
		name: "DiscoFish",
		appBundleId: "com.thabotech.discofish",
		appCategoryType: "public.app-category.music",
		extraResource: bundledFiles,
		darwinDarkModeSupport: true,
		extendInfo: {
			LSMinimumSystemVersion: "13.0",
			NSMicrophoneUsageDescription:
				"DiscoFish uses microphone access to capture and stream audio you explicitly choose to broadcast.",
			NSScreenCaptureUsageDescription:
				"DiscoFish captures audio from the apps you choose to broadcast. Screen video is not sent to listeners.",
			NSLocalNetworkUsageDescription:
				"DiscoFish connects with devices on your local network to stream audio.",
		},
		win32metadata: {
			CompanyName: "DiscoFish",
			ProductName: "DiscoFish",
		},
		...(shouldSign
			? {
					osxSign: {
						identity: CSC_NAME,
						optionsForFile: () => ({
							entitlements: "entitlements.mac.plist",
							hardenedRuntime: true,
						}),
					},
				}
			: {}),
		...(shouldNotarize
			? {
					osxNotarize: {
						appleId: APPLE_ID as string,
						appleIdPassword: APPLE_APP_SPECIFIC_PASSWORD as string,
						teamId: APPLE_TEAM_ID as string,
					},
				}
			: {}),
	},
	rebuildConfig: {},
	makers: [
		new MakerSquirrel({
			name: "DiscoFish",
			setupIcon: "./resources/logo.ico",
			// Shown in Windows' installed apps list, which fetches it from a URL.
			iconUrl: "https://discofishapp.com/favicon.ico",
		}),
		new MakerZIP({}, ["darwin", "linux", "win32"]),
		new MakerDMG({
			name: "DiscoFish",
			format: "ULFO",
		}),
	],
	plugins: [
		new VitePlugin({
			build: [
				{
					entry: "src/main/main.ts",
					config: "vite.main.config.ts",
				},
				{
					entry: "src/main/preload.ts",
					config: "vite.preload.config.ts",
				},
			],
			renderer: [
				{
					name: "main_window",
					config: "vite.config.ts",
				},
			],
		}),
		// Flip off the escape hatches Electron ships enabled by default. This app
		// is signed and notarized, and holds Screen Recording permission — so
		// without these, a local attacker can point the *signed* binary at their
		// own JavaScript (ELECTRON_RUN_AS_NODE, NODE_OPTIONS, --inspect) and
		// inherit that permission grant without tripping any Gatekeeper warning.
		new FusesPlugin({
			version: FuseVersion.V1,
			[FuseV1Options.RunAsNode]: false,
			[FuseV1Options.EnableCookieEncryption]: true,
			[FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
			[FuseV1Options.EnableNodeCliInspectArguments]: false,
			// Refuse to run app code that isn't inside the signed asar, and verify
			// the asar hasn't been tampered with.
			[FuseV1Options.OnlyLoadAppFromAsar]: true,
			[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
		}),
	],
};

export default config;
