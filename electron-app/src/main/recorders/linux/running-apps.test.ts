// @vitest-environment node
import fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listRunningApps } from "./running-apps";

afterEach(() => {
	vi.restoreAllMocks();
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
