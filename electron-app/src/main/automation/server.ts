import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import express from "express";
import {
	controlTokensMatch,
	generateControlToken,
} from "../../server/http/control-auth";
import { CommandError, type CommandResult } from "./commands";
import { callAutomation, defaultConnectionPath } from "./connection";
import { AUTOMATION_SERVER_TIMEOUT_MS } from "./request-timeouts";

export async function startAutomationServer(
	execute: (input: unknown) => Promise<CommandResult>,
	connectionPath = defaultConnectionPath(),
) {
	const directory = path.dirname(connectionPath);
	await fs.mkdir(directory, { recursive: true, mode: 0o700 });
	const stat = await fs.lstat(directory);
	if (
		!stat.isDirectory() ||
		stat.isSymbolicLink() ||
		(process.platform !== "win32" &&
			(stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0))
	)
		throw new Error(
			"Automation directory must be private to your user account.",
		);
	try {
		await callAutomation(
			{ command: "capabilities", args: {} },
			connectionPath,
			1000,
		);
		throw new CommandError(
			"ALREADY_RUNNING",
			"Another DiscoFish session already provides automation.",
		);
	} catch (error) {
		if (error instanceof CommandError && error.code === "ALREADY_RUNNING")
			throw error;
	}
	const token = generateControlToken();
	const router = express();
	router.use((req, res, next) => {
		res.setHeader("Cache-Control", "no-store");
		if (
			req.headers.origin ||
			!controlTokensMatch(`Bearer ${token}`, req.header("authorization"))
		) {
			res.sendStatus(403);
			return;
		}
		next();
	});
	router.use(express.json({ limit: "16kb" }));
	router.post("/command", async (req, res) => {
		res.json(await execute(req.body));
	});
	const server = http.createServer(router);
	server.requestTimeout = AUTOMATION_SERVER_TIMEOUT_MS;
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			server.off("error", reject);
			resolve();
		});
	});
	const address = server.address();
	if (!address || typeof address === "string")
		throw new Error("Automation could not start");
	const temporary = `${connectionPath}.${token}.tmp`;
	try {
		await fs.writeFile(
			temporary,
			JSON.stringify({ protocol: 1, port: address.port, token }),
			{ mode: 0o600, flag: "wx" },
		);
		await fs.rename(temporary, connectionPath);
	} catch (error) {
		server.closeAllConnections();
		server.close();
		await fs.rm(temporary, { force: true });
		throw error;
	}
	return {
		async close() {
			// Refuse subsequent commands immediately; in-flight capture actions may finish.
			server.closeAllConnections();
			await new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve())),
			);
			try {
				const current = JSON.parse(await fs.readFile(connectionPath, "utf8"));
				if (current.token === token)
					await fs.rm(connectionPath, { force: true });
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			}
		},
	};
}
