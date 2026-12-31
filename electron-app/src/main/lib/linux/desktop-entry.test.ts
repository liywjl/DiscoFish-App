// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
	execToBinary,
	isLaunchableApp,
	parseDesktopEntry,
} from "./desktop-entry";

describe("parseDesktopEntry", () => {
	it("reads keys from the [Desktop Entry] group only", () => {
		const entry = parseDesktopEntry(`
[Desktop Entry]
Name=Firefox
Exec=/snap/bin/firefox %u

[Desktop Action new-window]
Name=New Window
Exec=/snap/bin/firefox --new-window
`);
		expect(entry.Name).toBe("Firefox");
		expect(entry.Exec).toBe("/snap/bin/firefox %u");
	});

	it("keeps the first value when a key repeats, and ignores comments", () => {
		const entry = parseDesktopEntry(
			"[Desktop Entry]\n# a comment\nName=First\nName=Second\n",
		);
		expect(entry.Name).toBe("First");
	});
});

describe("execToBinary", () => {
	it("strips paths and field codes", () => {
		expect(execToBinary("/snap/bin/firefox %u")).toBe("firefox");
	});

	it("skips env assignments and wrapper commands", () => {
		expect(
			execToBinary("env BAMF_DESKTOP_FILE_HINT=x /usr/bin/spotify %U"),
		).toBe("spotify");
	});

	it("reads the real command from a Flatpak launcher", () => {
		expect(
			execToBinary(
				"/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=spotify --file-forwarding com.spotify.Client @@u %U @@",
			),
		).toBe("spotify");
	});

	it("does not mistake the run subcommand for the app", () => {
		expect(execToBinary("/usr/bin/snap run vlc %U")).toBe("vlc");
	});

	it("reads quoted paths, including ones with spaces", () => {
		expect(execToBinary('"/usr/bin/vlc" %U')).toBe("vlc");
		expect(execToBinary('"/opt/My Player/player" --new-window')).toBe("player");
	});

	it("reads the command out of a shell wrapper", () => {
		expect(execToBinary('sh -c "firefox --new-window"')).toBe("firefox");
		expect(execToBinary("bash -c 'firefox --new-window'")).toBe("firefox");
	});

	it("treats -c as a shell's flag only", () => {
		expect(execToBinary("player -c /etc/player.conf")).toBe("player");
	});

	it("keeps a quoted env assignment together", () => {
		expect(execToBinary('env FOO="a b" firefox')).toBe("firefox");
	});

	it("skips leading flags", () => {
		expect(execToBinary("/usr/bin/cursor --no-sandbox %F")).toBe("cursor");
	});

	it("returns null when there is no real binary", () => {
		expect(execToBinary("%U")).toBeNull();
	});
});

describe("isLaunchableApp", () => {
	const base = { Type: "Application", Name: "Firefox", Exec: "firefox %u" };

	it("accepts a normal application", () => {
		expect(isLaunchableApp(base)).toBe(true);
	});

	it("rejects desktop plumbing hidden from menus", () => {
		// NoDisplay is what distinguishes portals/URI handlers/Xwayland from apps.
		expect(isLaunchableApp({ ...base, NoDisplay: "true" })).toBe(false);
		expect(isLaunchableApp({ ...base, Hidden: "true" })).toBe(false);
	});

	it("rejects terminal programs and non-applications", () => {
		expect(isLaunchableApp({ ...base, Terminal: "true" })).toBe(false);
		expect(isLaunchableApp({ ...base, Type: "Link" })).toBe(false);
	});

	it("rejects entries missing a name or exec", () => {
		expect(isLaunchableApp({ Type: "Application", Name: "X" })).toBe(false);
	});
});
