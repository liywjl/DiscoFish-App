import { app } from "electron";
import { ignoreClosedOutput } from "./lib/closed-output";

// Without this, the error box for a closed terminal blocks the main process, and
// with it every listener's audio, until someone presses OK.
ignoreClosedOutput(process.stdout);
ignoreClosedOutput(process.stderr);

const commandIndex = process.argv.indexOf("--automation-cli");
if (commandIndex >= 0) {
	if (process.platform === "linux") {
		app.commandLine.appendSwitch("ozone-platform", "headless");
		app.disableHardwareAcceleration();
	}
	app.dock?.hide();
	void import("./lib/automation/cli")
		.then(async ({ runAutomationCli }) => {
			await app.whenReady();
			const code = await runAutomationCli(
				process.argv.slice(commandIndex + 1),
				undefined,
				undefined,
				() => app.exit(0),
			);
			if (code !== "mcp") process.stdout.write("", () => app.exit(code));
		})
		.catch((error) => {
			console.error(error);
			app.exit(1);
		});
} else {
	void import("./desktop");
}
