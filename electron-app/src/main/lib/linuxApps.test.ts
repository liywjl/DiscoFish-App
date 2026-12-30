// @vitest-environment node
import fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createParentLookup,
	execToBinary,
	isLaunchableApp,
	listRunningApps,
	loadAncestry,
	loadDesktopApps,
	parseDesktopEntry,
	parsePpid,
	withProcessNames,
} from "./linuxApps";

afterEach(() => {
	vi.restoreAllMocks();
});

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

describe("parsePpid", () => {
	it("survives spaces and parens in the comm field", () => {
		// Field 2 is comm, wrapped in parens; field 4 is ppid.
		expect(parsePpid("9596 (Web Content (x)) S 9313 9313 0 0")).toBe(9313);
	});

	it("returns null on garbage", () => {
		expect(parsePpid("nonsense")).toBeNull();
	});
});

describe("loadAncestry", () => {
	// 9596 (content) → 9313 (firefox) → 1
	const tree: Record<number, number> = { 9596: 9313, 9313: 1, 4242: 1 };
	const parentOf = async (pid: number) => tree[pid] ?? null;

	it("finds an ancestor up the chain", async () => {
		const isDescendant = await loadAncestry([9596], parentOf);
		expect(isDescendant(9596, 9313)).toBe(true);
	});

	it("treats a pid as its own descendant", async () => {
		const isDescendant = await loadAncestry([9313], parentOf);
		expect(isDescendant(9313, 9313)).toBe(true);
	});

	it("rejects an unrelated process", async () => {
		const isDescendant = await loadAncestry([4242], parentOf);
		expect(isDescendant(4242, 9313)).toBe(false);
	});

	it("gives up rather than looping forever on a cycle", async () => {
		const cyclic = async (pid: number) => (pid === 5 ? 6 : 5);
		const isDescendant = await loadAncestry([5], cyclic, 8);
		expect(isDescendant(5, 999)).toBe(false);
	});

	it("reads each shared ancestor once", async () => {
		const readParent = vi.fn(parentOf);
		await loadAncestry([9596, 9596, 9313], createParentLookup(readParent));
		expect(readParent.mock.calls.map(([pid]) => pid).sort()).toEqual([
			9313, 9596,
		]);
	});
});

describe("loadDesktopApps", () => {
	it("reuses parsed entries until the directory changes", async () => {
		const directory = await fsp.mkdtemp(path.join(tmpdir(), "desktop-apps-"));
		const writeEntry = (file: string, name: string, exec: string) =>
			fsp.writeFile(
				path.join(directory, file),
				`[Desktop Entry]\nName=${name}\nExec=${exec}\n`,
			);
		try {
			await writeEntry("firefox.desktop", "Firefox", "firefox %u");
			await fsp.utimes(directory, 1_000, 1_000);
			const readFile = vi.spyOn(fsp, "readFile");

			const first = await loadDesktopApps([directory]);
			const second = await loadDesktopApps([directory]);
			expect(readFile).toHaveBeenCalledTimes(1);
			expect([...second.keys()]).toEqual([...first.keys()]);

			await writeEntry("spotify.desktop", "Spotify", "spotify %U");
			await fsp.utimes(directory, 2_000, 2_000);
			const third = await loadDesktopApps([directory]);
			expect([...third.keys()].sort()).toEqual(["firefox", "spotify"]);
		} finally {
			await fsp.rm(directory, { recursive: true, force: true });
		}
	});
});

describe("withProcessNames", () => {
	const chrome = {
		name: "Google Chrome",
		binary: "google-chrome-stable",
		icon: null,
	};

	it("finds a browser whose launcher and process are named differently", () => {
		const apps = withProcessNames(new Map([[chrome.binary, chrome]]));

		expect(apps.get("chrome")).toBe(chrome);
	});

	it.each([
		["google-chrome", "google-chrome-stable", "chrome"],
		["microsoft-edge", "microsoft-edge-stable", "msedge"],
		["brave-browser", "brave-browser-stable", "brave"],
	])("names the browser after %s's main launcher, not an installed web app", (webAppLauncher, mainLauncher, processName) => {
		const browser = { name: "Browser", binary: mainLauncher, icon: null };
		const webApp = {
			name: "YouTube Music",
			binary: webAppLauncher,
			icon: null,
		};
		const apps = withProcessNames(
			new Map([
				[webApp.binary, webApp],
				[browser.binary, browser],
			]),
		);

		expect(apps.get(processName)).toBe(browser);
	});

	it("doesn't override an app that really is called that", () => {
		const own = { name: "Chrome Clone", binary: "chrome", icon: null };
		const apps = withProcessNames(
			new Map([
				[chrome.binary, chrome],
				[own.binary, own],
			]),
		);

		expect(apps.get("chrome")).toBe(own);
	});
});

describe("listRunningApps", () => {
	it("lists an AppImage under the process running from its image, not the runtime serving it", async () => {
		// As on GNOME: the runtime execs the app and forks a FUSE server, which is
		// reparented, so the server is no ancestor of the app's audio.
		const dataDir = await fsp.mkdtemp(path.join(tmpdir(), "appimage-apps-"));
		const image = "/home/u/Applications/Tone-Studio.AppImage";
		const mount = "/tmp/.mount_Tone-SaBcDe";
		const processes: Record<
			number,
			{ exe: string; comm: string; ppid: number }
		> = {
			4100: { exe: `${mount}/tonestudio`, comm: "tonestudio", ppid: 2870 },
			4106: { exe: image, comm: "Tone-Studio.App", ppid: 1974 },
			4180: { exe: `${mount}/tonestudio`, comm: "tonestudio", ppid: 4100 },
		};
		const mountinfo = `619 289 0:137 / ${mount} ro,nosuid,nodev,relatime shared:1015 - fuse.Tone-Studio.AppImage Tone-Studio.AppImage ro,user_id=1000,group_id=1000\n`;
		const procFile = (file: string): string | undefined => {
			if (file === "/proc/self/mountinfo") return mountinfo;
			const [, pid, name] = file.match(/^\/proc\/(\d+)\/(\w+)$/) ?? [];
			const process = processes[Number(pid)];
			if (!process) return undefined;
			if (name === "comm") return `${process.comm}\n`;
			if (name === "stat")
				return `${pid} (${process.comm}) S ${process.ppid} 1 1`;
			return undefined;
		};
		const readdir = fsp.readdir;
		const readFile = fsp.readFile;
		const readlink = fsp.readlink;
		vi.spyOn(fsp, "readdir").mockImplementation(((
			dir: string,
			...rest: never[]
		) =>
			dir === "/proc"
				? Promise.resolve(Object.keys(processes))
				: readdir(dir, ...rest)) as typeof fsp.readdir);
		vi.spyOn(fsp, "readFile").mockImplementation(((
			file: string,
			...rest: never[]
		) => {
			if (!String(file).startsWith("/proc/")) return readFile(file, ...rest);
			const text = procFile(String(file));
			return text === undefined
				? Promise.reject(new Error("ENOENT"))
				: Promise.resolve(text);
		}) as typeof fsp.readFile);
		vi.spyOn(fsp, "readlink").mockImplementation(((file: string) => {
			const pid = Number(String(file).match(/^\/proc\/(\d+)\/exe$/)?.[1]);
			const process = processes[pid];
			return process ? Promise.resolve(process.exe) : readlink(file);
		}) as typeof fsp.readlink);
		vi.stubEnv("XDG_DATA_DIRS", dataDir);
		try {
			await fsp.mkdir(path.join(dataDir, "applications"));
			await fsp.writeFile(
				path.join(dataDir, "applications", "appimagekit_tonestudio.desktop"),
				`[Desktop Entry]\nType=Application\nName=Tone Studio (Beta)\nExec=${image} %U\n`,
			);
			const apps = await listRunningApps();
			expect(apps.filter((app) => app.name === "Tone Studio (Beta)")).toEqual([
				expect.objectContaining({ pid: 4100 }),
			]);
		} finally {
			vi.unstubAllEnvs();
			await fsp.rm(dataDir, { recursive: true, force: true });
		}
	});

	it("lists an AppImage whose AppRun links to its program under that program, not the runtime", async () => {
		// linuxdeploy makes AppRun a link to the program, and the runtime execs
		// AppRun, so the program's process name is AppRun.
		const dataDir = await fsp.mkdtemp(path.join(tmpdir(), "appimage-apps-"));
		const image = "/home/u/Applications/Tone-Studio.AppImage";
		const mount = "/tmp/.mount_Tone-SaBcDe";
		const processes: Record<
			number,
			{ exe: string; comm: string; ppid: number }
		> = {
			4100: { exe: `${mount}/usr/bin/tonestudio`, comm: "AppRun", ppid: 2870 },
			4106: { exe: image, comm: "Tone-Studio.App", ppid: 1974 },
			4180: { exe: `${mount}/usr/bin/tonestudio`, comm: "AppRun", ppid: 4100 },
		};
		const mountinfo = `619 289 0:137 / ${mount} ro,nosuid,nodev,relatime shared:1015 - fuse.Tone-Studio.AppImage Tone-Studio.AppImage ro,user_id=1000,group_id=1000\n`;
		const procFile = (file: string): string | undefined => {
			if (file === "/proc/self/mountinfo") return mountinfo;
			const [, pid, name] = file.match(/^\/proc\/(\d+)\/(\w+)$/) ?? [];
			const process = processes[Number(pid)];
			if (!process) return undefined;
			if (name === "comm") return `${process.comm}\n`;
			if (name === "stat")
				return `${pid} (${process.comm}) S ${process.ppid} 1 1`;
			return undefined;
		};
		const readdir = fsp.readdir;
		const readFile = fsp.readFile;
		const readlink = fsp.readlink;
		vi.spyOn(fsp, "readdir").mockImplementation(((
			dir: string,
			...rest: never[]
		) =>
			dir === "/proc"
				? Promise.resolve(Object.keys(processes))
				: readdir(dir, ...rest)) as typeof fsp.readdir);
		vi.spyOn(fsp, "readFile").mockImplementation(((
			file: string,
			...rest: never[]
		) => {
			if (!String(file).startsWith("/proc/")) return readFile(file, ...rest);
			const text = procFile(String(file));
			return text === undefined
				? Promise.reject(new Error("ENOENT"))
				: Promise.resolve(text);
		}) as typeof fsp.readFile);
		vi.spyOn(fsp, "readlink").mockImplementation(((file: string) => {
			const pid = Number(String(file).match(/^\/proc\/(\d+)\/exe$/)?.[1]);
			const process = processes[pid];
			return process ? Promise.resolve(process.exe) : readlink(file);
		}) as typeof fsp.readlink);
		vi.stubEnv("XDG_DATA_DIRS", dataDir);
		try {
			await fsp.mkdir(path.join(dataDir, "applications"));
			await fsp.writeFile(
				path.join(dataDir, "applications", "appimagekit_tonestudio.desktop"),
				`[Desktop Entry]\nType=Application\nName=Tone Studio (Beta)\nExec=${image} %U\n`,
			);
			const apps = await listRunningApps();
			expect(apps.filter((app) => app.name === "Tone Studio (Beta)")).toEqual([
				expect.objectContaining({ pid: 4100 }),
			]);
		} finally {
			vi.unstubAllEnvs();
			await fsp.rm(dataDir, { recursive: true, force: true });
		}
	});
});
