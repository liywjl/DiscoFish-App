import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { app, dialog } from "electron";

function confirmInstallConflict(conflictType: string): boolean {
	const isRunning = conflictType === "existsAndRunning";
	return (
		dialog.showMessageBoxSync({
			type: "question",
			buttons: ["Cancel", isRunning ? "Open Installed App" : "Replace"],
			defaultId: 0,
			cancelId: 0,
			message: "DiscoFish is already in Applications.",
			detail: isRunning
				? "Open the running copy and close this one?"
				: "Replace the installed copy with this version?",
		}) === 1
	);
}

/** Returns true when Electron is quitting this copy to open the installed app. */
export function offerMoveToApplications(): boolean {
	if (process.platform !== "darwin" || !app.isPackaged) return false;
	if (app.isInApplicationsFolder()) return false;

	const userData = app.getPath("userData");
	const promptShownPath = path.join(userData, "install-location-prompt-shown");
	if (existsSync(promptShownPath)) return false;

	const response = dialog.showMessageBoxSync({
		type: "question",
		buttons: ["Move to Applications", "Keep Current Location"],
		defaultId: 0,
		cancelId: 1,
		message: "Move DiscoFish to Applications?",
		detail:
			"Keep DiscoFish in your Applications folder so it’s easy to find. The app will reopen after moving.",
	});

	try {
		mkdirSync(userData, { recursive: true });
		writeFileSync(promptShownPath, "");
	} catch (error) {
		console.warn("[main] Could not save install prompt choice:", error);
	}

	if (response !== 0) return false;

	try {
		return app.moveToApplicationsFolder({
			conflictHandler: confirmInstallConflict,
		});
	} catch (error) {
		console.error("[main] Could not move to Applications:", error);
		dialog.showMessageBoxSync({
			type: "warning",
			buttons: ["Continue"],
			message: "DiscoFish couldn’t move to Applications.",
			detail:
				"You can keep using DiscoFish here. To move it later, quit the app and drag it to Applications in Finder.",
		});
		return false;
	}
}
