import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioInputDevice } from "../../shared/channel-input";
import { getChannelTheme } from "../../shared/channel-themes";
import { hostFetch } from "../lib/host-api";
import { errorMessage } from "../lib/read-error";
import { keepEqualItems } from "../lib/structural-equal";
import type {
	Channel,
	ChannelInput,
	InputOption,
	WindowInfo,
} from "../lib/types";
import { uid } from "../lib/utils";
import { usePolling } from "./usePolling";

type FailureReporter = "banner" | "caller";

type ChannelSnapshot = {
	listenerCount?: number;
	channels: Array<{
		id: string;
		name: string;
		color?: string;
		theme?: string | null;
		listenerCount: number;
		inputDetails: ChannelInput[];
	}>;
};

const REQUEST_TIMEOUT_MS = 10000;
// Starting a capture can sit behind a macOS permission prompt, which the host
// waits 60 seconds for. Giving up sooner reports a failure while the host carries
// on and attaches the input anyway.
const CAPTURE_START_TIMEOUT_MS = 65_000;
const CAPTURE_START_ENDPOINTS = new Set([
	"start-window",
	"start-microphone",
	"start-device",
]);

async function request(endpoint: string, body?: unknown, signal?: AbortSignal) {
	const timeoutMs = CAPTURE_START_ENDPOINTS.has(endpoint)
		? CAPTURE_START_TIMEOUT_MS
		: REQUEST_TIMEOUT_MS;
	const response = await hostFetch(`/api/host/${endpoint}`, {
		method: body === undefined ? "GET" : "POST",
		headers: { "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: signal
			? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
			: AbortSignal.timeout(timeoutMs),
	});
	const result = await response.json();
	if (!response.ok)
		throw new Error(result.error ?? "Could not update channels.");
	return result;
}

function isKnownAppName(app: string | undefined): app is string {
	return Boolean(app) && app !== "undefined" && app !== "null";
}

function appLabel(win: WindowInfo): string {
	const app = win.ownerAppName?.trim();
	return isKnownAppName(app) ? app : `Unknown app (PID ${win.ownerPID})`;
}

function inputIdForWindow(win: WindowInfo) {
	return `window_${win.windowID}`;
}

function isCapturableWindow(win: WindowInfo) {
	return Boolean(win.title?.trim() && win.windowID && win.ownerPID);
}

function matchesSource(input: ChannelInput, sourceId: string) {
	return (
		(input.sourceId ?? input.streamId) === sourceId ||
		input.streamId === sourceId
	);
}

function startWindowBody(channelId: string, win: WindowInfo) {
	return {
		channelId,
		windowID: win.windowID,
		windowTitle: win.title,
		ownerPID: win.ownerPID,
		ownerAppName: win.ownerAppName,
	};
}

function windowLabel(win: WindowInfo): string {
	return `${appLabel(win)} - ${win.title}`;
}

export function windowsToInputOptions(windows: WindowInfo[]): InputOption[] {
	const seen = new Map<string, InputOption>();
	for (const win of windows) {
		if (!win.title?.trim()) continue;
		const key = `window:${win.windowID}`;
		if (!seen.has(key)) {
			seen.set(key, {
				id: inputIdForWindow(win),
				name: windowLabel(win),
				icon: win.icon,
				isWindow: true,
				windowID: win.windowID,
				ownerPID: win.ownerPID,
				ownerAppName: win.ownerAppName,
			});
		}
	}
	const options = Array.from(seen.values());
	return options
		.map((option) => ({
			...option,
			detail:
				options.filter((other) => other.name === option.name).length > 1
					? `PID ${option.ownerPID} · Window ${option.windowID}`
					: undefined,
		}))
		.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function toChannel(channel: ChannelSnapshot["channels"][number]): Channel {
	return {
		id: channel.id,
		name: channel.name,
		theme: channel.theme ?? null,
		color: getChannelTheme(channel.theme)?.ink ?? channel.color ?? "#e950ff",
		inputs: channel.inputDetails,
		listeners: channel.listenerCount,
	};
}

function needsInitialization(snapshot: ChannelSnapshot) {
	return (
		!snapshot.channels.length ||
		snapshot.channels.some((channel) => channel.theme === undefined)
	);
}

export const CHANNEL_POLL_MS = 1000;

export function useChannels(availableWindows: WindowInfo[]) {
	const [channels, setChannels] = useState<Channel[]>([]);
	const [listenerCount, setListenerCount] = useState<number>();
	const [isLoadingChannels, setIsLoadingChannels] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const sequence = useRef(0);
	const initialized = useRef(false);
	const pending = useRef(0);
	const queue = useRef(Promise.resolve());
	const latestChannels = useRef(channels);
	const latestWindows = useRef(availableWindows);

	useEffect(() => {
		latestChannels.current = channels;
		latestWindows.current = availableWindows;
	});

	const refresh = useCallback(async (signal?: AbortSignal) => {
		const current = ++sequence.current;
		let data: ChannelSnapshot = await request("channels", undefined, signal);
		if (current !== sequence.current) return;
		if (!initialized.current) {
			if (needsInitialization(data)) {
				await request("channel-command", { action: "initialize" }, signal);
				data = await request("channels", undefined, signal);
				if (current !== sequence.current) return;
			}
			initialized.current = true;
		}
		const next = data.channels.map(toChannel);
		setChannels((previous) =>
			keepEqualItems(previous, next, (channel) => channel.id),
		);
		setListenerCount(data.listenerCount);
		setIsLoadingChannels(false);
	}, []);

	const mutate = useCallback(
		(
			operation: () => Promise<unknown>,
			failureShownBy: FailureReporter = "banner",
		) => {
			pending.current++;
			sequence.current++;
			const result = queue.current.then(async () => {
				try {
					await operation();
					await refresh();
					setError(null);
				} catch (failure) {
					if (failureShownBy === "banner")
						setError(errorMessage(failure, "Could not update channels."));
					throw failure;
				} finally {
					pending.current--;
				}
			});
			queue.current = result.catch(() => {});
			return result;
		},
		[refresh],
	);

	usePolling(
		async (signal) => {
			if (pending.current) return;
			try {
				await refresh(signal);
			} catch (failure) {
				if (!signal.aborted)
					setError(errorMessage(failure, "Could not load channels."));
			}
		},
		{ intervalMs: CHANNEL_POLL_MS },
	);

	const command = useCallback(
		(body: unknown) =>
			mutate(() => request("channel-command", body)).catch(() => {}),
		[mutate],
	);
	const availableInputOptions = useMemo(
		() => windowsToInputOptions(availableWindows),
		[availableWindows],
	);
	const addChannel = useCallback(
		() =>
			command({
				action: "create",
				id: uid("ch"),
				name: `Channel ${latestChannels.current.length + 1}`,
			}),
		[command],
	);
	const removeChannel = useCallback(
		(id: string) => command({ action: "remove", id }),
		[command],
	);
	const renameChannel = useCallback(
		(id: string, name: string) => command({ action: "update", id, name }),
		[command],
	);
	const setChannelTheme = useCallback(
		(id: string, theme: string) => command({ action: "update", id, theme }),
		[command],
	);
	const addInput = useCallback(
		async (channelId: string, sourceId: string) => {
			const win = latestWindows.current.find(
				(candidate) =>
					isCapturableWindow(candidate) &&
					inputIdForWindow(candidate) === sourceId,
			);
			if (!win) return;
			await mutate(() =>
				request("start-window", startWindowBody(channelId, win)),
			);
		},
		[mutate],
	);
	const addMicrophone = useCallback(
		(channelId: string, device: AudioInputDevice, inputChannel = 1) =>
			mutate(
				() =>
					request("start-microphone", {
						channelId,
						deviceUID: device.uid,
						channel: inputChannel,
						displayName:
							device.channelCount > 1
								? `${device.name} · Input ${inputChannel}`
								: device.name,
					}),
				"caller",
			),
		[mutate],
	);
	const removeInput = useCallback(
		async (channelId: string, sourceId: string) => {
			const input = latestChannels.current
				.find((channel) => channel.id === channelId)
				?.inputs.find((candidate) => matchesSource(candidate, sourceId));
			if (!input) return;
			await mutate(() =>
				request("stop", { channelId, streamId: input.streamId }),
			);
		},
		[mutate],
	);
	const setInputDevice = useCallback(
		(
			channelId: string,
			sourceId: string,
			device: AudioInputDevice | null,
			firstChannel: number,
		) =>
			mutate(async () => {
				const win = latestWindows.current.find(
					(window) => inputIdForWindow(window) === sourceId,
				);
				if (!win) throw new Error("The selected window is no longer available");
				const snapshot: ChannelSnapshot = await request("channels");
				const previous = snapshot.channels
					.find((channel) => channel.id === channelId)
					?.inputDetails.find(
						(input) => (input.sourceId ?? input.streamId) === sourceId,
					);
				const data = device
					? await request("start-device", {
							channelId,
							deviceUID: device.uid,
							firstChannel,
							sourceId,
							displayName: `${device.name} · ${firstChannel}–${firstChannel + 1}`,
						})
					: await request("start-window", startWindowBody(channelId, win));
				if (previous && previous.streamId !== data.streamId)
					await request("stop", { channelId, streamId: previous.streamId });
			}, "caller"),
		[mutate],
	);
	const dismissError = useCallback(() => setError(null), []);
	return {
		channels,
		listenerCount,
		isLoadingChannels,
		error,
		dismissError,
		availableInputOptions,
		setInputDevice,
		addMicrophone,
		addChannel,
		removeChannel,
		renameChannel,
		setChannelTheme,
		addInput,
		removeInput,
	};
}
