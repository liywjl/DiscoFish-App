import { describe, expect, it } from "vitest";
import { shouldExcludeApp } from "./app-filters";

describe("shouldExcludeApp", () => {
	it.each([
		"Pianoteq 8",
		"Olympia Radio",
		"Electronic Music Studio",
		"Pathfinder",
		"Beatmaps",
		"Ahmad's Player",
	])("keeps %s, which only contains a filtered word", (name) => {
		expect(shouldExcludeApp(name)).toBe(false);
	});

	it.each([
		"Notes",
		"Apple Maps",
		"Electron Helper",
		"PIA",
		"Private Internet Access",
		"ExpressVPN",
		"Some Other VPN",
		"NoNameVPN",
		"Hide.me",
		"TextEdit",
		"CalendarAgent",
		"NotesHelper",
		"PhotosAgent",
	])("excludes %s", (name) => {
		expect(shouldExcludeApp(name)).toBe(true);
	});
});
