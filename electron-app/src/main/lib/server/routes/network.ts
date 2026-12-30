import express from "express";
import { VITE_DEV_PORT } from "../../../../shared/ports";
import { getLocalIP } from "../network";
import { errorMessage } from "../request-errors";
import type { CreateAudioServerOptions } from "../state-types";

type NetworkRouteDeps = Pick<CreateAudioServerOptions, "port" | "p2p" | "iroh">;

function isIrohToggle(enabled: unknown, network: unknown): enabled is boolean {
	if (typeof enabled !== "boolean") return false;
	return !enabled || network === "direct" || network === "internet";
}

export function networkRoutes({
	port,
	p2p,
	iroh,
}: NetworkRouteDeps): express.Router {
	const router = express.Router();

	router.get("/info", (_req, res) => {
		res.json({
			ip: getLocalIP(),
			apiPort: port,
			devUiPort: VITE_DEV_PORT,
			prodUiPort: port,
		});
	});

	// P2P (Holepunch DHT) tunnel control. `supported: false` when the main
	// process didn't wire a P2P manager (e.g. unit-test servers).
	router.get("/p2p", (_req, res) => {
		if (!p2p) {
			res.json({ supported: false });
			return;
		}
		res.json({ supported: true, ...p2p.getStatus() });
	});

	router.post("/p2p", (req, res) => {
		if (!p2p) {
			res.status(503).json({ error: "P2P is not available" });
			return;
		}
		const enabled = req.body?.enabled;
		if (typeof enabled !== "boolean") {
			res.status(400).json({ error: "Body must include enabled: boolean" });
			return;
		}
		(enabled ? p2p.enableHost() : p2p.disableHost())
			.then((status) => res.json({ supported: true, ...status }))
			.catch((error: unknown) => {
				res
					.status(500)
					.json({ error: errorMessage(error, "P2P toggle failed") });
			});
	});

	// Regenerate the host's pairing keypair. The old code stops working
	// immediately — the only way to revoke a leaked code.
	router.post("/p2p/reset-code", (_req, res) => {
		if (!p2p) {
			res.status(503).json({ error: "P2P is not available" });
			return;
		}
		p2p
			.resetPairingCode()
			.then((status) => res.json({ supported: true, ...status }))
			.catch((error: unknown) => {
				res
					.status(500)
					.json({ error: errorMessage(error, "Could not reset code") });
			});
	});

	router.get("/iroh", (_req, res) => {
		res.json(iroh?.getStatus() ?? { available: false, enabled: false });
	});

	router.post("/iroh", (req, res) => {
		if (!iroh) {
			res.status(503).json({ error: "Iroh is not available" });
			return;
		}
		const { enabled, network } = req.body ?? {};
		if (!isIrohToggle(enabled, network)) {
			res.status(400).json({
				error: "Choose enabled: boolean and network: direct or internet",
			});
			return;
		}
		const operation = enabled ? iroh.enable(network) : iroh.disable();
		operation
			.then((status) => res.json(status))
			.catch((error: unknown) => {
				res
					.status(500)
					.json({ error: errorMessage(error, "Iroh toggle failed") });
			});
	});

	router.post("/iroh/reset-ticket", (_req, res) => {
		if (!iroh) {
			res.status(503).json({ error: "Iroh is not available" });
			return;
		}
		iroh
			.reset()
			.then((status) => res.json(status))
			.catch((error: unknown) => {
				res
					.status(500)
					.json({ error: errorMessage(error, "Iroh reset failed") });
			});
	});

	return router;
}
