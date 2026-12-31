function quietLaunchArgs(argv = process.argv, platform = process.platform) {
	if (platform !== "darwin") return [];
	const showsWindow = argv.includes("--on-screen");
	return showsWindow
		? ["--use-mock-keychain"]
		: ["--use-mock-keychain", "--in-background"];
}

module.exports = { quietLaunchArgs };
