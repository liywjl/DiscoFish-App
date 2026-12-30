import { runAutomationCli } from "./lib/automation/cli";

void runAutomationCli(process.argv.slice(2)).then((code) => {
	if (code !== "mcp") process.exitCode = code;
});
