function isPortInUse(error: unknown): boolean {
	return (
		error instanceof Error &&
		(error as NodeJS.ErrnoException).code === "EADDRINUSE"
	);
}

export function describeStartupFailure(error: unknown, port: number): string {
	if (isPortInUse(error)) {
		return `Port ${port} is already in use by another app or another copy of DiscoFish. Quit it, then open DiscoFish again.`;
	}
	const detail = error instanceof Error ? error.message : String(error);
	return `DiscoFish hit an error while starting: ${detail}`;
}
