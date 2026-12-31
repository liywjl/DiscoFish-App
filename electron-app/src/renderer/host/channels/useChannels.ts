import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	appSource,
	type ChannelInput,
	type StartCaptureBody,
} from "../../../shared/channel-input";
import { getChannelTheme } from "../../../shared/channel-themes";
import type {
	ChannelSnapshot,
	HostChannel,
} from "../../../shared/host-payloads";
import type {
	AudioInputDevice,
	CapturableApp,
} from "../../../shared/recorder-messages";
import { hostFetch } from "../../server-api/host-api";
import { uid } from "../../ui/utils";
import { errorMessage } from "../requests/read-error";
import { keepEqualItems } from "../requests/structural-equal";
import { usePolling } from "../requests/usePolling";
import type { Channel, InputOption } from "./channel-types";

type FailureReporter = "banner" | "caller";

const REQUEST_TIMEOUT_MS = 10000;
// Starting a capture can sit behind a macOS permission prompt, which the host
// waits 60 seconds for. Giving up sooner reports a failure while the host carries
// on and attaches the input anyway.
const CAPTURE_START_TIMEOUT_MS = 65_000;
async function request(endpoint: string, body?: unknown, signal?: AbortSignal) {
	const timeoutMs =
		endpoint === "start-capture"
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

function startCapture(body: StartCaptureBody): Promise<{ streamId: string }> {
	return request("start-capture", body);
}

function isKnownAppName(name: string | undefined): name is string {
	return Boolean(name) && name !== "undefined" && name !== "null";
}

function appLabel(app: CapturableApp): string {
	const name = app.appName?.trim();
	return isKnownAppName(name) ? name : `Unknown app (PID ${app.appPid})`;
}

function inputIdForApp(app: CapturableApp) {
	return `app_${app.id}`;
}

function isCapturable(app: CapturableApp) {
	return Boolean(app.title?.trim() && app.id && app.appPid);
}

function matchesSource(input: ChannelInput, sourceId: string) {
	return (
		(input.sourceId ?? input.streamId) === sourceId ||
		input.streamId === sourceId
	);
}

function sourceLabel(app: CapturableApp): string {
	return `${appLabel(app)} - ${app.title}`;
}

export function appsToInputOptions(apps: CapturableApp[]): InputOption[] {
	const titled = apps.filter((app) => app.title?.trim());
	const distinct = new Map(titled.map((app) => [app.id, app]));
	const nameCounts = new Map<string, number>();
	for (const app of distinct.values()) {
		const name = sourceLabel(app);
		nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
	}
	return Array.from(distinct.values(), (app) => {
		const name = sourceLabel(app);
		const isNameShared = (nameCounts.get(name) ?? 0) > 1;
		return {
			id: inputIdForApp(app),
			name,
			icon: app.icon,
			detail: isNameShared ? `PID ${app.appPid} · ID ${app.id}` : undefined,
		};
	}).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function toChannel(channel: HostChannel): Channel {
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

export function useChannels(availableApps: CapturableApp[]) {
	const [channels, setChannels] = useState<Channel[]>([]);
	const [listenerCount, setListenerCount] = useState<number>();
	const [isLoadingChannels, setIsLoadingChannels] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const sequence = useRef(0);
	const initialized = useRef(false);
	const pending = useRef(0);
	const queue = useRef(Promise.resolve());
	const latestChannels = useRef(channels);
	const latestApps = useRef(availableApps);

	useEffect(() => {
		latestChannels.current = channels;
		latestApps.current = availableApps;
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
		() => appsToInputOptions(availableApps),
		[availableApps],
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
	const ensureChannel = useCallback(
		() => command({ action: "initialize" }),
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
			const app = latestApps.current.find(
				(candidate) =>
					isCapturable(candidate) && inputIdForApp(candidate) === sourceId,
			);
			if (!app) return;
			await mutate(() => startCapture({ channelId, source: appSource(app) }));
		},
		[mutate],
	);
	const addMicrophone = useCallback(
		(channelId: string, device: AudioInputDevice, inputChannel = 1) =>
			mutate(
				() =>
					startCapture({
						channelId,
						source: {
							kind: "microphone",
							deviceUID: device.uid,
							channel: inputChannel,
						},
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
				const app = latestApps.current.find(
					(candidate) => inputIdForApp(candidate) === sourceId,
				);
				if (!app) throw new Error("The selected app is no longer available");
				const snapshot: ChannelSnapshot = await request("channels");
				const previous = snapshot.channels
					.find((channel) => channel.id === channelId)
					?.inputDetails.find(
						(input) => (input.sourceId ?? input.streamId) === sourceId,
					);
				const data = device
					? await startCapture({
							channelId,
							source: { kind: "device", deviceUID: device.uid, firstChannel },
							sourceId,
							displayName: `${device.name} · ${firstChannel}–${firstChannel + 1}`,
						})
					: await startCapture({ channelId, source: appSource(app) });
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
		ensureChannel,
		removeChannel,
		renameChannel,
		setChannelTheme,
		addInput,
		removeInput,
	};
}
