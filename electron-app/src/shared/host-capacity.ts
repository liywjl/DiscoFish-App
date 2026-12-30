export function assessCapacity(
	channels: number,
	inputs: number,
	listeners: number,
) {
	if (channels > 12 || inputs > 36 || listeners > 900) {
		return {
			title: "Very large setup",
			message:
				"Stability at this size is unverified. Audio may stutter or fall behind. You can continue adding channels and listeners; test with your actual inputs and network before an event.",
		};
	}
	if (channels > 6 || inputs > 18 || listeners > 600) {
		return {
			title: "Larger setup",
			message:
				"Stability depends on your computer, audio inputs and network. You can continue adding channels and listeners. Watch system health and test your setup before an event.",
		};
	}
	if (channels > 3) {
		return {
			title: "More channels, more processing",
			message:
				"Active channels and additional audio inputs use more processing power. Listener count also increases network traffic.",
		};
	}
	return null;
}
