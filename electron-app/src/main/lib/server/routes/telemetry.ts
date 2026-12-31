import { release as osRelease } from "node:os";
import type { Diagnostics } from "@discofish/protocol";
import express from "express";
import type { AppMeta, PerfPayload } from "../../../../shared/host-payloads";
import { resolveAppVersion } from "../app-version";
import type { AudioRouter } from "../audio-router";
import type { ListenerSessions } from "../listener-sessions";
import type { PerfMetrics } from "../perf-metrics";
import { listStreams } from "../serialization";
import type { ServerState } from "../state-types";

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
	const appMeta: AppMeta = {
		version: resolveAppVersion(),
		lastUpdateCheckAt: null,
	};

	function channelLevels(streamLevels: Record<string, number>) {
		const levels: Record<string, number> = {};
		// For each channel, calculate the max audio level from its streams
		for (const channel of state.channels.values()) {
			levels[channel.id] = Math.max(
				0,
				...channel.streamIds.map((streamId) => streamLevels[streamId] || 0),
			);
		}
		return levels;
	}

	router.get("/app-meta", (_req, res) => {
		res.json(appMeta);
	});

	// Placeholder "check for updates" endpoint (no auto-updater wired yet).
	router.post("/check-updates", (_req, res) => {
		appMeta.lastUpdateCheckAt = Date.now();
		res.json({ ok: true, ...appMeta, updateAvailable: false });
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
		const streams = listStreams(state.streams);
		const clients = sessions.describe();
		const payload: PerfPayload = {
			...metrics.snapshot(),
			listeners: {
				total: streams.reduce((total, stream) => total + stream.clientCount, 0),
				streams,
			},
			users: { count: clients.length, clients },
			resources: resources(),
			helperConnected: state.helperConnected,
		};
		res.json(payload);
	});

	return router;
}
