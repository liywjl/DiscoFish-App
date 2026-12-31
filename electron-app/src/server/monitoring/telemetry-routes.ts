import { release as osRelease } from "node:os";
import type { Diagnostics } from "@discofish/protocol";
import express from "express";
import type { AppMeta, PerfPayload } from "../../shared/host-payloads";
import type { AudioRouter } from "../audio/audio-router";
import type { ListenerSessions } from "../listeners/listener-sessions";
import type { ServerState } from "../server-state";
import { resolveAppVersion } from "./app-version";
import type { PerfMetrics } from "./perf-metrics";

type TelemetryRouteDeps = {
	state: ServerState;
	diagnostics: Diagnostics;
	metrics: Pick<PerfMetrics, "snapshot">;
	sessions: Pick<ListenerSessions, "describe">;
	router: Pick<AudioRouter, "readLevels">;
	resources(): Record<string, number>;
};

function runtimeEnvironment(appVersion: string) {
	return {
		appVersion,
		platform: process.platform,
		osVersion: osRelease(),
		architecture: process.arch,
		runtime: process.versions.electron ? "electron" : "node",
		runtimeVersion: process.versions.electron ?? process.versions.node,
	};
}

export function telemetryRoutes({
	state,
	diagnostics,
	metrics,
	sessions,
	router: audioRouter,
	resources,
}: TelemetryRouteDeps): express.Router {
	const router = express.Router();
	const appMeta: AppMeta = { version: resolveAppVersion() };

	function channelLevels(streamLevels: Record<string, number>) {
		const levels: Record<string, number> = {};
		// For each channel, calculate the max audio level from its streams
		for (const channel of state.channels.values()) {
			levels[channel.id] = Math.max(
				0,
				...channel.inputs.map(({ streamId }) => streamLevels[streamId] || 0),
			);
		}
		return levels;
	}

	router.get("/app-meta", (_req, res) => {
		res.json(appMeta);
	});

	// Audio levels per channel and per stream
	router.get("/audio-levels", (_req, res) => {
		const levels = audioRouter.readLevels(performance.now());
		res.json({
			channelLevels: channelLevels(levels.streamLevels),
			...levels,
		});
	});

	router.get("/support", (_req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.json({
			role: "host",
			availability: "available",
			snapshot: diagnostics.snapshot(),
			environment: runtimeEnvironment(appMeta.version),
		});
	});

	router.get("/diagnostics", (_req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.json(diagnostics.snapshot());
	});

	router.get("/perf", (_req, res) => {
		const clients = sessions.describe();
		const payload: PerfPayload = {
			...metrics.snapshot(),
			users: { count: clients.length, clients },
			resources: resources(),
			helperConnected: state.recorderConnected,
		};
		res.json(payload);
	});

	return router;
}
