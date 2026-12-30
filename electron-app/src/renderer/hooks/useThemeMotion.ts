import { useSyncExternalStore } from "react";

const storageKey = "discofish-theme-animations";
const preferenceEvent = "discofish-theme-animations-changed";
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
let sessionEnabled = true;
let storageUnavailable = false;

function readEnabled() {
	if (storageUnavailable) return sessionEnabled;
	try {
		return localStorage.getItem(storageKey) !== "off";
	} catch {
		return sessionEnabled;
	}
}

function setEnabled(enabled: boolean) {
	sessionEnabled = enabled;
	try {
		localStorage.setItem(storageKey, enabled ? "on" : "off");
	} catch {
		storageUnavailable = true;
		// Keep the control usable when browser storage is unavailable.
	}
	window.dispatchEvent(new Event(preferenceEvent));
}

function subscribePreference(onChange: () => void) {
	window.addEventListener(preferenceEvent, onChange);
	window.addEventListener("storage", onChange);
	return () => {
		window.removeEventListener(preferenceEvent, onChange);
		window.removeEventListener("storage", onChange);
	};
}

function subscribeReducedMotion(onChange: () => void) {
	const media = window.matchMedia(reducedMotionQuery);
	media.addEventListener("change", onChange);
	return () => media.removeEventListener("change", onChange);
}

function readReducedMotion() {
	return window.matchMedia(reducedMotionQuery).matches;
}

export function useThemeMotion() {
	const enabled = useSyncExternalStore(subscribePreference, readEnabled);
	const reducedMotion = useSyncExternalStore(
		subscribeReducedMotion,
		readReducedMotion,
	);
	return {
		enabled,
		reducedMotion,
		motionAllowed: enabled && !reducedMotion,
		setEnabled,
	};
}
