import fsp from "node:fs/promises";
import path from "node:path";

/** Mount point → image file name, for each AppImage mounted by its runtime. */
export type AppImageMounts = Map<string, string>;

const APPIMAGE_MOUNT_PREFIX = ".mount_";
const FUSE_TYPE_PREFIX = "fuse.";

/** mountinfo escapes spaces and other separators as octal. */
function unescapeMountField(field: string): string {
	return field.replace(/\\([0-7]{3})/g, (_, octal) =>
		String.fromCharCode(Number.parseInt(octal, 8)),
	);
}

// An AppImage's runtime mounts it at a `.mount_` directory, with the image's
// file name as the FUSE type, and forks the server that keeps it mounted. The
// app runs from the mount, so the server is no ancestor of the app's audio.
export async function loadAppImageMounts(): Promise<AppImageMounts> {
	const mountinfo = await fsp
		.readFile("/proc/self/mountinfo", "utf8")
		.catch(() => "");
	const mounts: AppImageMounts = new Map();
	for (const line of mountinfo.split("\n")) {
		const [mountFields, fsFields] = line.split(" - ");
		const mountPoint = unescapeMountField(mountFields.split(" ")[4] ?? "");
		const fsType = unescapeMountField(fsFields?.split(" ")[0] ?? "");
		const isAppImage =
			path.basename(mountPoint).startsWith(APPIMAGE_MOUNT_PREFIX) &&
			fsType.startsWith(FUSE_TYPE_PREFIX);
		if (!isAppImage) continue;
		mounts.set(mountPoint, fsType.slice(FUSE_TYPE_PREFIX.length).toLowerCase());
	}
	return mounts;
}

export function imageRunningFrom(
	exe: string,
	appImageMounts: AppImageMounts,
): string | null {
	for (const [mountPoint, image] of appImageMounts) {
		if (exe.startsWith(`${mountPoint}/`)) return image;
	}
	return null;
}
