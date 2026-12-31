export declare const RPC_READY: number;
export declare const RPC_ERROR: number;
export declare const RPC_DIAGNOSTIC: number;

type ReadyMessage = { port: number };

type DiagnosticMessage = {
	name: string;
	values: Record<string, unknown>;
};

export declare function encodeReady(port: number): string;

export declare function encodeDiagnostic(
	name: string,
	values: Record<string, unknown>,
): string;

export declare function encodeError(error: unknown): string;

export declare function parseReady(text: string): ReadyMessage | null;

export declare function parseDiagnostic(text: string): DiagnosticMessage | null;
