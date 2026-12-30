export type AutomationSetup = {
	enabled: boolean;
	installed: boolean;
	launcherPath: string;
	command: string;
	pathHint: string;
	mcpConfig: string;
};
export type AutomationAction =
	| "status"
	| "enable"
	| "disable"
	| "install"
	| "uninstall";
