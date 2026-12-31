export const LOOPBACK_HOST = "127.0.0.1";

export function loopbackOrigin(port: number): string {
	return `http://${LOOPBACK_HOST}:${port}`;
}

export function audioInputUrl(port: number, controlToken: string): string {
	return `ws://${LOOPBACK_HOST}:${port}/api/audio-input?token=${controlToken}`;
}
