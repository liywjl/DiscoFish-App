import { loadDesktopApps, withProcessNames } from "./installed-apps";
import { type AudioTarget, streamBelongsToApp } from "./pipewire";
import { createParentLookup, loadAncestry } from "./processes";
import { createAppBinaryLookup, type RunningApp } from "./running-apps";

export type BelongsTo = (stream: AudioTarget, app: RunningApp) => boolean;

// Many apps run through these, so their binary doesn't identify any one app.
const SHARED_RUNTIME =
	/^(python[\d.]*|pypy[\d.]*|node|nodejs|deno|bun|ruby[\d.]*|perl[\d.]*|php[\d.]*|lua[\d.]*|java|mono|gjs|sh|bash|dash|zsh|env|electron[\d.]*|wine[\w.-]*|bwrap|flatpak-spawn)$/;

/** Ancestry claims a launcher's children, unless a child is an installed app itself. */
export async function loadStreamOwners(
	streams: AudioTarget[],
): Promise<BelongsTo> {
	// A launcher's child is known by the app it shows as in the list, so a
	// Flatpak, AppImage or game script it started is that app's, whatever its
	// executable is called.
	const processes = createAppBinaryLookup();
	const [isDescendant, desktopApps] = await Promise.all([
		loadAncestry(
			streamPids(streams),
			createParentLookup(),
			undefined,
			processes.binaryOf,
		),
		loadDesktopApps(),
	]);
	const installedBinaries = new Set(
		[...withProcessNames(desktopApps).keys(), ...processes.appBinaries].filter(
			(binary) => !SHARED_RUNTIME.test(binary),
		),
	);
	return (stream, app) =>
		streamBelongsToApp(stream, app, isDescendant, installedBinaries);
}

function streamPids(streams: AudioTarget[]): number[] {
	return streams.flatMap(({ pid }) => (pid === null ? [] : [pid]));
}
