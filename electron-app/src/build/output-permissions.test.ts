// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { shareOutputFolders } from "./output-permissions";

const modeOf = (directory: string) => fs.statSync(directory).mode & 0o777;

// The packager builds in a private temporary folder, whose mode ends up in the
// ZIP: anyone but the person who extracted it gets "Permission denied".
it.skipIf(process.platform === "win32")(
	"lets other users run an installed Linux package",
	() => {
		const output = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-output-"));
		expect(modeOf(output)).toBe(0o700);

		shareOutputFolders([output]);

		expect(modeOf(output)).toBe(0o755);
	},
);
