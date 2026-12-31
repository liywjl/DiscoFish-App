import os from "node:os";
import path from "node:path";

export function xdgDataDirs(): string[] {
	const dataHome = process.env.XDG_DATA_HOME ?? "";
	const userDir = path.isAbsolute(dataHome)
		? dataHome
		: path.join(os.homedir(), ".local/share");
	const dataDirs = process.env.XDG_DATA_DIRS?.split(":") ?? [];
	return [userDir, ...dataDirs.filter((dir) => path.isAbsolute(dir))];
}
