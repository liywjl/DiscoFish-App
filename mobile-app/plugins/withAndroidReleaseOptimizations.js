const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = function withAndroidReleaseOptimizations(config) {
	return withAppBuildGradle(config, (cfg) => {
		// Expo's default file disables optimisation even when R8 is enabled.
		cfg.modResults.contents = cfg.modResults.contents.replace(
			"proguard-android.txt",
			"proguard-android-optimize.txt",
		);
		return cfg;
	});
};
