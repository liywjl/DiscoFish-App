import { fileURLToPath } from "node:url";
import { IrohProcess, resolveIrohBinary } from "./process.mjs";

const desktopApp = fileURLToPath(
	new URL("../../electron-app", import.meta.url),
);

function irohExecutable() {
	const executable = resolveIrohBinary(desktopApp);
	if (!executable) throw new Error("Build Iroh first: pnpm build:iroh");
	return executable;
}

export class IrohDevProcess extends IrohProcess {
	constructor() {
		super(irohExecutable());
	}

	async client(ticket, options = {}) {
		const { client, port } = await this.request("client", {
			...options,
			ticket,
		});
		return { port, close: () => this.request("close-client", { client }) };
	}
}

export { resolveIrohBinary };
