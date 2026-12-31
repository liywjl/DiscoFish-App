export const APP_NAME = "DiscoFish";

const EXCLUDED_BUNDLE_IDS = new Set([
	// DiscoFish itself — must match appBundleId in forge.config.ts so the
	// app never offers to capture its own audio.
	"com.thabotech.discofish",
	"com.apple.finder",
	"com.apple.TextEdit",
	"com.apple.Notes",
	"com.apple.Preview",
	"com.apple.Calculator",
	"com.apple.ScriptEditor2",
	"com.apple.systempreferences",
	"com.apple.SystemPreferences",
	"com.apple.ActivityMonitor",
	"com.apple.dt.Xcode",
	"com.apple.Terminal",
	"com.apple.iTerm2",
	"com.googlecode.iterm2",
	"com.microsoft.VSCode",
	"com.visualstudio.code.oss",
	"com.sublimetext.4",
	"com.sublimetext.3",
	"com.apple.dt.Instruments",
	"com.apple.Console",
	"com.apple.Maps",
	"com.apple.reminders",
	"com.apple.iCal",
	"com.apple.iWork.Keynote",
	"com.apple.iWork.Numbers",
	"com.apple.iWork.Pages",
	"com.apple.iCloud.Notes",
	"com.figma.Desktop",
	"com.bohemiancoding.sketch3",
	"com.apple.Photos",
	"com.apple.FontBook",
	"com.apple.KeychainAccess",
	"com.apple.airportutility",
	"com.apple.BluetoothSetup",
	"com.apple.preferencepanes",
	"com.apple.Stickies",
	"com.apple.Dictionary",
	"com.apple.Grapher",
	"com.apple.bootcamp",
	"com.apple.DiskUtility",
	"com.apple.installer",
	"com.apple.news",
	"com.apple.AppStore",
	"com.apple.iBooksX",
	"com.apple.Wallet",
	"com.apple.Home",
	"com.apple.MobileSMS",
	"com.apple.mail",
	"com.apple.AddressBook",
]);

const EXCLUDED_NAME_PATTERNS = [
	"electron",
	"discofish",
	"finder",
	"textedit",
	"notes",
	"preview",
	"calculator",
	"script editor",
	"terminal",
	"activity monitor",
	"console",
	"font book",
	"keychain",
	"airport",
	"bluetooth setup",
	"system preferences",
	"system settings",
	"maps",
	"reminders",
	"calendar",
	"photos",
	"stickies",
	"dictionary",
	"thesaurus",
	"grapher",
	"boot camp",
	"disk utility",
	"installer",
	"feedback assistant",
	"license",
	"about this mac",
	"vpn",
	"tunnelblick",
	"nordvpn",
	"expressvpn",
	"surfshark",
	"protonvpn",
	"wireguard",
	"openvpn",
	"private internet access",
	"pia",
	"cyberghost",
	"ipvanish",
	"hotspotshield",
	"windscribe",
	"torguard",
	"tunsafe",
	"vyprvpn",
	"safervpn",
	"purevpn",
	"betternet",
	"hide.me",
	"hide my ass",
	"hma",
	"perfect privacy",
	"mullvad",
	"airvpn",
];

export function shouldExcludeApp(name: string, bundleId?: string) {
	if (bundleId && EXCLUDED_BUNDLE_IDS.has(bundleId)) {
		return true;
	}

	const normalizedName = name.trim().toLowerCase();
	if (!normalizedName) {
		return false;
	}
	// macOS helpers run words together, as in CalendarAgent.
	const separatedName = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

	// Whole words only: "pia" must not hide Pianoteq, or "electron" an instrument.
	// VPN is the exception, because products run it into their name.
	return (
		normalizedName.includes("vpn") ||
		EXCLUDED_NAME_PATTERNS.some(
			(pattern) =>
				hasWord(normalizedName, pattern) || hasWord(separatedName, pattern),
		)
	);
}

function hasWord(name: string, word: string): boolean {
	let from = name.indexOf(word);
	while (from !== -1) {
		const before = name[from - 1];
		const after = name[from + word.length];
		if (!isWordCharacter(before) && !isWordCharacter(after)) return true;
		from = name.indexOf(word, from + 1);
	}
	return false;
}

function isWordCharacter(character: string | undefined): boolean {
	return character !== undefined && /[a-z0-9]/.test(character);
}
