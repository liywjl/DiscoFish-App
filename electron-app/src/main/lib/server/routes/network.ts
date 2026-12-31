import express from "express";
import type {
	HostInfo,
	P2PHostStatus,
	P2PStatus,
} from "../../../../shared/host-payloads";
import { VITE_DEV_PORT } from "../../../../shared/ports";
import { getLocalIP } from "../network";
import { errorMessage } from "../request-errors";
import type { CreateAudioServerOptions } from "../state-types";

type NetworkRouteDeps = Pick<CreateAudioServerOptions, "port" | "p2p" | "iroh">;

function isIrohToggle(enabled: unknown, network: unknown): enabled is boolean {
	if (typeof enabled !== "boolean") return false;
	return !enabled || network === "direct" || network === "internet";
}

function describeP2P(status: { host: P2PHostStatus }): P2PStatus {
	return { supported: true, ...status };
}

function reply<Status>(
	res: express.Response,
	operation: Promise<Status>,
	fallback: string,
) {
	operation
		.then((status) => res.json(status))
		.catch((error: unknown) => {
			res.status(500).json({ error: errorMessage(error, fallback) });
		});
}

export function networkRoutes({
	port,
	p2p,
	iroh,
}: NetworkRouteDeps): express.Router {
	const router = express.Router();

	router.get("/info", (_req, res) => {
		const info: HostInfo = {
			ip: getLocalIP(),
			apiPort: port,
			devUiPort: VITE_DEV_PORT,
			prodUiPort: port,
		};
		res.json(info);
	});

	// P2P (Holepunch DHT) tunnel control. `supported: false` when the main
	// process didn't wire a P2P manager (e.g. unit-test servers).
	router.get("/p2p", (_req, res) => {
		const status: P2PStatus = p2p
			? describeP2P(p2p.getStatus())
			: { supported: false };
		res.json(status);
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
		const operation = enabled ? p2p.enableHost() : p2p.disableHost();
		reply(res, operation.then(describeP2P), "P2P toggle failed");
	});

	// Regenerate the host's pairing keypair. The old code stops working
	// immediately — the only way to revoke a leaked code.
	router.post("/p2p/reset-code", (_req, res) => {
		if (!p2p) {
			res.status(503).json({ error: "P2P is not available" });
			return;
		}
		reply(
			res,
			p2p.resetPairingCode().then(describeP2P),
			"Could not reset code",
		);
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
		reply(res, operation, "Iroh toggle failed");
	});

	router.post("/iroh/reset-ticket", (_req, res) => {
		if (!iroh) {
			res.status(503).json({ error: "Iroh is not available" });
			return;
		}
		reply(res, iroh.reset(), "Iroh reset failed");
	});

	return router;
}
