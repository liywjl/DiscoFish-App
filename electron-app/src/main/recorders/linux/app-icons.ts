import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { xdgDataDirs } from "./xdg-data-dirs";

/**
 * Icon sizes to try, nearest-useful first. The picker renders at 20px, so a
 * small icon is plenty — and every icon is base64'd into the app list on each
 * poll, so preferring 64px over 512px keeps that payload sensible.
 */
const ICON_SIZE_PREFERENCE = [
	"64x64",
	"48x48",
	"72x72",
	"96x96",
	"128x128",
	"32x32",
	"256x256",
	"24x24",
	"16x16",
];
/** Skip anything unreasonably large rather than inline it into every poll. */
const MAX_ICON_BYTES = 256 * 1024;
/** Resolved icons keyed by Icon= value; they don't change while we run. */
const iconCache = new Map<string, Promise<string | undefined>>();

function exists(file: string): Promise<boolean> {
	return fsp.access(file).then(
		() => true,
		() => false,
	);
}

async function firstExisting(candidates: string[]): Promise<string | null> {
	const found = await Promise.all(candidates.map(exists));
	return candidates[found.indexOf(true)] ?? null;
}

function iconRoots(): string[] {
	const home = os.homedir();
	return [
		...xdgDataDirs().map((dir) => path.join(dir, "icons")),
		path.join(home, ".local/share/icons"),
		path.join(home, ".icons"),
		"/usr/share/icons",
		"/usr/local/share/icons",
		"/var/lib/flatpak/exports/share/icons",
		path.join(home, ".local/share/flatpak/exports/share/icons"),
		"/var/lib/snapd/desktop/icons",
		"/usr/share/pixmaps",
	];
}

async function iconCandidatesIn(root: string, name: string): Promise<string[]> {
	// Flat directories like /usr/share/pixmaps have no theme/size nesting.
	const flat = path.join(root, `${name}.png`);
	const themes = await fsp.readdir(root).catch((): string[] => []);
	const themed = themes.flatMap((theme) =>
		ICON_SIZE_PREFERENCE.map((size) =>
			path.join(root, theme, size, "apps", `${name}.png`),
		),
	);
	return [flat, ...themed];
}

/**
 * Finds a PNG for an Icon= value.
 *
 * Only PNG: the renderer hardcodes a `data:image/png;base64,` prefix, so an SVG
 * would need rasterizing — apps that ship SVG only just keep the default glyph.
 */
export async function findIconFile(icon: string): Promise<string | null> {
	// Icon= is allowed to be an absolute path, which is what snaps tend to use.
	if (icon.startsWith("/")) {
		return icon.endsWith(".png") && (await exists(icon)) ? icon : null;
	}

	const name = icon.replace(/\.(png|svg|xpm)$/, "");
	const candidatesPerRoot = await Promise.all(
		iconRoots().map((root) => iconCandidatesIn(root, name)),
	);
	return firstExisting(candidatesPerRoot.flat());
}

async function readIcon(icon: string): Promise<string | undefined> {
	const file = await findIconFile(icon);
	if (!file) return undefined;
	try {
		const { size } = await fsp.stat(file);
		if (size > MAX_ICON_BYTES) return undefined;
		return (await fsp.readFile(file)).toString("base64");
	} catch {
		return undefined;
	}
}

export function loadIcon(icon: string | null): Promise<string | undefined> {
	if (!icon) return Promise.resolve(undefined);
	let cached = iconCache.get(icon);
	if (!cached) {
		cached = readIcon(icon);
		iconCache.set(icon, cached);
	}
	return cached;
}
