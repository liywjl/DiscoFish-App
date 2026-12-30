import express from "express";
import type { ListenerSettings } from "../listener-settings";

type ListenerSettingsRouteDeps = {
	settings: ListenerSettings;
	broadcastToListeners(payload: string): void;
};

export function listenerSettingsRoutes({
	settings,
	broadcastToListeners,
}: ListenerSettingsRouteDeps): express.Router {
	const router = express.Router();

	router.get("/listener-settings", (_req, res) => {
		res.json(settings.current);
	});

	router.post("/listener-settings", async (req, res) => {
		const enabled = req.body?.animatedThemes;
		if (typeof enabled !== "boolean") {
			res.status(400).json({ error: "animatedThemes must be a boolean" });
			return;
		}
		try {
			await settings.setAnimatedThemes(enabled);
		} catch {
			res.status(500).json({ error: "Could not save listener settings" });
			return;
		}
		broadcastToListeners(settings.message);
		res.json(settings.current);
	});

	return router;
}
