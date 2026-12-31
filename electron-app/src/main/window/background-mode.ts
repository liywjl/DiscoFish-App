import { app, type BrowserWindowConstructorOptions } from "electron";

export function isInBackground() {
	return app.commandLine.hasSwitch("in-background");
}

export function backgroundWindowOptions(): BrowserWindowConstructorOptions {
	if (!isInBackground()) return {};
	return { show: false, paintWhenInitiallyHidden: true };
}

export function backgroundWebPreferences(): Electron.WebPreferences {
	if (!isInBackground()) return {};
	return {
		backgroundThrottling: false,
		disableHtmlFullscreenWindowResize: true,
	};
}
