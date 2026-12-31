export const RPC_READY = 0; // worklet → UI: JSON { port }
export const RPC_ERROR = 1; // worklet → UI: error message string
export const RPC_DIAGNOSTIC = 2; // worklet → UI: allowlisted bridge event

const HIGHEST_TCP_PORT = 65535;

function parseJson(text) {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function isObject(value) {
	return typeof value === "object" && value !== null;
}

function isTcpPort(value) {
	return Number.isInteger(value) && value > 0 && value <= HIGHEST_TCP_PORT;
}

export function encodeReady(port) {
	return JSON.stringify({ port });
}

export function encodeDiagnostic(name, values) {
	return JSON.stringify({ name, values });
}

export function encodeError(error) {
	return String(error?.message || error);
}

export function parseReady(text) {
	const message = parseJson(text);
	if (!isObject(message) || !isTcpPort(message.port)) return null;
	return { port: message.port };
}

export function parseDiagnostic(text) {
	const message = parseJson(text);
	const isDiagnostic =
		isObject(message) &&
		typeof message.name === "string" &&
		isObject(message.values);
	if (!isDiagnostic) return null;
	return { name: message.name, values: message.values };
}
