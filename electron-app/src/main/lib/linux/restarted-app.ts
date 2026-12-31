import type { RunningApp } from "./running-apps";

const APPIMAGE_FILE = /\.appimage$/i;

/**
 * Whether a running app is the one a capture followed before it restarted. The
 * list shows one row per name, but programs can share one, as GNOME Terminal and
 * Ptyxis do, and apps started by a generic script, such as every GOG game's
 * start.sh, share a binary, so both must match. An AppImage's binary is its
 * image's file name, which an update can change along with the version.
 */
export function isRestartOf(
	app: RunningApp,
	captured: RunningApp | null,
): boolean {
	if (captured?.name !== app.name) return false;
	const areBothAppImages = [captured.binary, app.binary].every((binary) =>
		APPIMAGE_FILE.test(binary),
	);
	return captured.binary === app.binary || areBothAppImages;
}
