import { capacityArgs, capacityCli } from "../capacity/run-scenario.mjs";

const packageManager = process.env.npm_execpath;
const pnpm =
	packageManager?.endsWith(".js") || packageManager?.endsWith(".cjs")
		? [process.execPath, packageManager]
		: ["pnpm"];
const check = (name, args, scope, timeoutMs = 180000) => ({
	name,
	command: [...pnpm, ...args],
	scope,
	timeoutMs,
});
const desktop = (name, args, scope) =>
	check(name, ["--filter", "./electron-app", ...args], scope);

export const coverageGaps = [
	"No physical audio capture/output, Bluetooth alignment, Wi-Fi capacity or public Internet/NAT verification.",
	"No native iOS/Android lifecycle, permissions, screen-lock or battery testing; the mobile bridge runs under Node.",
	"No installed Electron package, signing, notarization or platform driver verification.",
	"Browser checks use synthetic audio. Engine coverage is reported per run; no browser profile establishes installed Safari/WebView or audible output.",
];

export function makeProfile(profile, { output, duration = 12 }) {
	const quick = [
		check("style", ["lint"], "Repository formatting and lint rules"),
		desktop(
			"desktop-types",
			["exec", "tsc", "--noEmit"],
			"Renderer/shared types",
		),
		desktop(
			"desktop-tests",
			["test"],
			"Unit/integration, seeded audio simulations and packaging logic",
		),
		check(
			"mobile-bundle",
			["--filter", "./mobile-app", "run", "bundle:backend"],
			"Bare worklet bundle for iOS/Android targets; no native installation",
		),
		check(
			"mobile-types",
			["--filter", "./mobile-app", "exec", "tsc", "--noEmit"],
			"Mobile TypeScript",
		),
		check(
			"mobile-bridge",
			["--filter", "./mobile-app", "run", "test:backend"],
			"Real TCP and encrypted private-DHT bridge; no physical phone",
		),
		{
			name: "lab-tests",
			command: [
				process.execPath,
				"--test",
				"scripts/verification/verification.test.mjs",
			],
			scope: "Runner deadlines, reporting and local inference boundary",
			timeoutMs: 30000,
		},
	];
	const browser = [
		desktop("build-main", ["run", "build:main"], "Production server build"),
		desktop(
			"build-renderer",
			["run", "build:renderer"],
			"Production listener build",
		),
		desktop(
			"browser-playback",
			[
				"exec",
				"playwright",
				"test",
				"--config",
				"playwright.lab.config.ts",
				"--project",
				"chromium-*",
			],
			"Real Chromium Opus playback, channel changes, reconnect, local diagnostic artifacts",
		),
		desktop(
			"dashboard-ui",
			[
				"exec",
				"playwright",
				"test",
				"--config",
				"playwright.dashboard.config.ts",
			],
			"Dashboard findings, evidence navigation, filters and responsive layout",
		),
	];
	const capacity = (name, args) => ({
		name,
		command: [
			process.execPath,
			capacityCli,
			...capacityArgs({ duration, report: `${output}/${name}.json`, ...args }),
		],
		scope:
			"Synthetic delivery on loopback; no hardware capture or audible playback",
		timeoutMs: (duration + 190) * 1000,
	});
	if (profile === "quick") return quick;
	if (profile === "browser") return browser;
	if (profile === "browsers") {
		const playback = browser.find((check) => check.name === "browser-playback");
		playback.command.push("--project", "firefox-*", "--project", "webkit-*");
		playback.scope =
			"Chromium, Firefox and WebKit synthetic playback and recovery; no installed mobile app";
		return browser;
	}
	if (profile === "full" || profile === "soak")
		return [
			...quick,
			...browser,
			capacity("capacity-local", { clients: 65 }),
			capacity("capacity-disruption", { clients: 65, scenario: "disruption" }),
			capacity("capacity-p2p", { clients: 20, transport: "p2p" }),
		];
	throw new Error("Profile must be quick, browser, browsers, full or soak");
}
