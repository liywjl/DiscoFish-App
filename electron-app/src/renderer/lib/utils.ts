export function uid(prefix: string) {
	return `${prefix}_${Math.random()
		.toString(16)
		.slice(2)}_${Date.now().toString(16)}`;
}

export function pluralize(count: number, singular: string) {
	return count === 1 ? singular : `${singular}s`;
}

export function formatDateTime(ts: number | null | undefined) {
	if (!ts) return "Never";
	try {
		return new Date(ts).toLocaleString();
	} catch {
		return "—";
	}
}

export function formatBytesPerSec(bps: number) {
	if (!Number.isFinite(bps) || bps <= 0) return "0 B/s";
	const units = ["B/s", "KB/s", "MB/s", "GB/s"];
	let v = bps;
	let i = 0;
	while (v >= 1024 && i < units.length - 1) {
		v /= 1024;
		i++;
	}
	return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatBytes(b: number) {
	if (!Number.isFinite(b) || b <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let v = b;
	let i = 0;
	while (v >= 1024 && i < units.length - 1) {
		v /= 1024;
		i++;
	}
	return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
