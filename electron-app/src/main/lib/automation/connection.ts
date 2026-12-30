import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { AUTOMATION_CALL_TIMEOUT_MS } from "../request-timeouts";
import {
	CommandError,
	type CommandRequest,
	type CommandResult,
} from "./commands";

export const defaultConnectionPath = () =>
	path.join(os.homedir(), ".discofish", "automation", "connection.json");
const connectionSchema = z
	.object({
		port: z.number().int().min(1).max(65535),
		token: z.string().regex(/^[a-f0-9]{64}$/),
		protocol: z.literal(1),
	})
	.strict();
async function readConnection(connectionPath: string) {
	try {
		const stat = await fs.lstat(connectionPath);
		if (
			!stat.isFile() ||
			stat.size > 4096 ||
			(process.platform !== "win32" &&
				((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))
		)
			throw new Error("Unsafe discovery file");
		return connectionSchema.parse(
			JSON.parse(await fs.readFile(connectionPath, "utf8")),
		);
	} catch {
		throw new CommandError(
			"APP_UNAVAILABLE",
			"Open DiscoFish and enable Command line & automation in Settings.",
		);
	}
}
export async function callAutomation(
	request: CommandRequest,
	connectionPath = defaultConnectionPath(),
	timeoutMs = AUTOMATION_CALL_TIMEOUT_MS,
): Promise<CommandResult> {
	const connection = await readConnection(connectionPath);
	try {
		const response = await fetch(
			`http://127.0.0.1:${connection.port}/command`,
			{
				method: "POST",
				headers: {
					authorization: `Bearer ${connection.token}`,
					"content-type": "application/json",
				},
				body: JSON.stringify(request),
				signal: AbortSignal.timeout(timeoutMs),
				redirect: "error",
			},
		);
		if (!response.ok)
			throw new CommandError(
				"ACCESS_DENIED",
				"Automation access expired or was disabled. Check DiscoFish Settings.",
			);
		return (await response.json()) as CommandResult;
	} catch (error) {
		if (error instanceof CommandError) throw error;
		throw new CommandError(
			"APP_UNAVAILABLE",
			"DiscoFish did not respond. Open the app and check automation access. A timed-out action may have completed; inspect status before retrying.",
		);
	}
}
