export type AccentName = "cyan" | "pink" | "amber" | "green";

const STORAGE_KEY = "accent";
const DEFAULT: AccentName = "cyan";

export const ACCENTS: { name: AccentName; label: string; swatch: string }[] = [
	{ name: "cyan", label: "Cyan", swatch: "#00e3fd" },
	{ name: "pink", label: "Pink", swatch: "#ff7cf5" },
	{ name: "amber", label: "Amber", swatch: "#fcd34d" },
	{ name: "green", label: "Green", swatch: "#8eff71" },
];

export function getAccent(): AccentName {
	try {
		const v = localStorage.getItem(STORAGE_KEY);
		if (v === "cyan" || v === "pink" || v === "amber" || v === "green") {
			return v;
		}
	} catch {
		// localStorage unavailable (SSR, private mode edge cases)
	}
	return DEFAULT;
}

export function applyAccent(name: AccentName) {
	if (name === "cyan") {
		delete document.body.dataset.accent;
	} else {
		document.body.dataset.accent = name;
	}
}

export function setAccent(name: AccentName) {
	try {
		localStorage.setItem(STORAGE_KEY, name);
	} catch {
		// ignore persistence failure — still apply in-memory
	}
	applyAccent(name);
}
