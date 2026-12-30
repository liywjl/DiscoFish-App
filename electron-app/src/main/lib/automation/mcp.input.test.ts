// @vitest-environment node
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { openMcpInput, serveMcp } from "./mcp";

// Electron's own code replaces process.stdin on Windows with a stream that is
// always at end of input, so MCP could never receive a request there.
it("reads MCP requests from the real standard input on Windows", () => {
	const standardInput = new PassThrough();
	const openSocket = vi.fn(() => standardInput);

	const input = openMcpInput("win32", openSocket);

	expect(openSocket).toHaveBeenCalledWith({
		fd: 0,
		readable: true,
		writable: false,
	});
	expect(input).toBe(standardInput);
});

it("reads a file given as standard input on Windows", () => {
	const fileInput = new PassThrough();
	const openFile = vi.fn(() => fileInput);

	const input = openMcpInput(
		"win32",
		() => {
			throw new Error("ERR_INVALID_FD_TYPE");
		},
		openFile,
	);

	expect(openFile).toHaveBeenCalledOnce();
	expect(input).toBe(fileInput);
});

it("falls back when standard input can't be opened at all", () => {
	const input = openMcpInput(
		"win32",
		() => {
			throw new Error("ERR_INVALID_FD_TYPE");
		},
		() => {
			throw new Error("EBADF");
		},
	);

	expect(input).toBe(process.stdin);
});

it("keeps process.stdin on other platforms", () => {
	expect(openMcpInput("linux")).toBe(process.stdin);
	expect(openMcpInput("darwin")).toBe(process.stdin);
});

it("reports the end of input even if it comes as soon as the server starts", async () => {
	const input = new PassThrough();
	const ended = vi.fn();
	const server = await serveMcp(async () => ({ ok: true, data: {} }), {
		input,
		onInputEnd: ended,
	});

	input.end();
	await new Promise((resolve) => setImmediate(resolve));
	await server.close();

	expect(ended).toHaveBeenCalledOnce();
});
