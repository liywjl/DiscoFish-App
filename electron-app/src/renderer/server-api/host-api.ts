import type {
	AutomationAction,
	AutomationSetup,
} from "../../shared/automation";
// The host control API (/api/host/*) is gated by a per-launch secret that only
// the genuine desktop host window holds. The Electron main process injects it
// into this renderer through the preload bridge (window.audioStreamer). Plain
// LAN browsers and P2P listener WebViews never receive it, so their calls to the
// control API are rejected — they only ever need the /api/stream-ws WebSocket.
//
// Use hostFetch instead of fetch for every /api/host/* request.

import type { SystemActions } from "../../shared/permissions";
import type { UpdateStatus } from "../../shared/updates";
import { makeWsUrl } from "./server-messages";

export interface AudioStreamerBridge {
	version: number;
	automation?: (action: AutomationAction) => Promise<AutomationSetup>;
	saveSupportReport?: (text: string) => Promise<"saved" | "cancelled">;
	controlToken?: string;
	systemInfo?: () => Promise<
		Pick<SystemActions, "platform" | "packaged" | "macOSVersion">
	>;
	openSettings?: SystemActions["openSettings"];
	restart?: SystemActions["restart"];
	checkForUpdates?: () => Promise<UpdateStatus>;
	openUpdateDownload?: () => Promise<void>;
}

export function getHostBridge(): AudioStreamerBridge | undefined {
	return (window as unknown as { audioStreamer?: AudioStreamerBridge })
		.audioStreamer;
}

function getControlToken(): string {
	const bridge = (window as unknown as { audioStreamer?: AudioStreamerBridge })
		.audioStreamer;
	return bridge?.controlToken ?? "";
}

export function hostFetch(
	input: RequestInfo | URL,
	init: RequestInit = {},
): Promise<Response> {
	const token = getControlToken();
	const headers = new Headers(init.headers);
	if (token) headers.set("x-control-token", token);
	return fetch(input, { ...init, headers });
}

export function hostSocketUrl(path: string): string | null {
	const token = getControlToken();
	if (!token) return null;
	const url = new URL(makeWsUrl(path));
	url.searchParams.set("token", token);
	return url.toString();
}
