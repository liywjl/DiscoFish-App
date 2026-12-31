import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AutomationSetup } from "../../../shared/automation";
import { AutomationSettings } from "./AutomationSettings";

const setup: AutomationSetup = {
	enabled: false,
	installed: false,
	launcherPath: "/Users/test/.local/bin/discofish",
	command: "discofish status --json",
	pathHint: "Add the command directory to PATH.",
	mcpConfig:
		'{"mcpServers":{"discofish":{"command":"/Applications/DiscoFish","args":["--automation-cli","mcp"]}}}',
};
afterEach(() => {
	delete (window as unknown as { audioStreamer?: unknown }).audioStreamer;
});
it("enables access, installs a launcher, copies MCP configuration and revokes access", async () => {
	const automation = vi.fn(async (action: string) => {
		if (action === "enable") setup.enabled = true;
		if (action === "disable") setup.enabled = false;
		if (action === "install") setup.installed = true;
		return { ...setup };
	});
	Object.assign(window, { audioStreamer: { automation } });
	const copy = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText: copy },
	});
	render(<AutomationSettings onBack={() => {}} />);
	fireEvent.click(
		await screen.findByRole("button", { name: "Enable local access" }),
	);
	await screen.findByText("Enabled", { selector: '[role="status"]' });
	fireEvent.click(screen.getByRole("button", { name: "Install CLI command" }));
	await screen.findByRole("button", { name: "Remove CLI command" });
	fireEvent.click(
		screen.getByRole("button", { name: "Copy MCP configuration" }),
	);
	await waitFor(() => expect(copy).toHaveBeenCalledWith(setup.mcpConfig));
	fireEvent.click(screen.getByRole("button", { name: "Disable local access" }));
	await screen.findByText("Disabled", { selector: '[role="status"]' });
	expect(automation.mock.calls.map((call) => call[0])).toEqual([
		"status",
		"enable",
		"install",
		"disable",
	]);
});
it("explains when setup is unavailable in a listener browser", async () => {
	render(<AutomationSettings onBack={() => {}} />);
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"installed desktop app",
	);
});
