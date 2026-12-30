import { createDiagnostics } from "@discofish/protocol";

export const mobileDiagnostics = createDiagnostics();
Object.defineProperty(globalThis, "discofishMobileDiagnostics", {
	value: Object.freeze({ snapshot: () => mobileDiagnostics.snapshot() }),
	configurable: true,
});
