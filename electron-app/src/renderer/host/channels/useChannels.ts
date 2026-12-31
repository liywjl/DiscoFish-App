import { useCallback, useEffect, useMemo, useRef } from "react";
import { appSource, appStreamId } from "../../../shared/channel-input";
import type {
	AudioInputDevice,
	CapturableApp,
} from "../../../shared/recorder-messages";
import { uid } from "../../ui/utils";
import { toAppOptions } from "./app-options";
import {
	readChannels,
	sendChannelCommand,
	startCapture,
	stopCapture,
} from "./channel-api";
import { findInput } from "./input-source";
import { useChannelSync } from "./useChannelSync";

function isCapturable(app: CapturableApp) {
	return Boolean(app.title?.trim() && app.id && app.appPid);
}

export function useChannels(availableApps: CapturableApp[]) {
	const {
		channels,
		listenerCount,
		isLoadingChannels,
		error,
		dismissError,
		change,
	} = useChannelSync();
	const latestChannels = useRef(channels);
	const latestApps = useRef(availableApps);
	const appOptions = useMemo(
		() => toAppOptions(availableApps),
		[availableApps],
	);

	useEffect(() => {
		latestChannels.current = channels;
		latestApps.current = availableApps;
	});

	const command = useCallback(
		(body: unknown) => change(() => sendChannelCommand(body)).catch(() => {}),
		[change],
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
		async (channelId: string, appId: string) => {
			const app = latestApps.current.find(
				(candidate) =>
					isCapturable(candidate) && appStreamId(candidate) === appId,
			);
			if (!app) return;
			await change(() => startCapture({ channelId, source: appSource(app) }));
		},
		[change],
	);
	const addMicrophone = useCallback(
		(channelId: string, device: AudioInputDevice, inputChannel = 1) =>
			change(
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
		[change],
	);
	const removeInput = useCallback(
		async (channelId: string, sourceId: string) => {
			const input = latestChannels.current
				.find((channel) => channel.id === channelId)
				?.inputs.find(
					(candidate) =>
						candidate.sourceId === sourceId || candidate.streamId === sourceId,
				);
			if (!input) return;
			await change(() => stopCapture(channelId, input.streamId));
		},
		[change],
	);
	const setInputDevice = useCallback(
		(
			channelId: string,
			appId: string,
			device: AudioInputDevice | null,
			firstChannel: number,
		) =>
			change(async () => {
				const app = latestApps.current.find(
					(candidate) => appStreamId(candidate) === appId,
				);
				if (!app) throw new Error("The selected app is no longer available");
				const snapshot = await readChannels();
				const channel = snapshot.channels.find(
					(candidate) => candidate.id === channelId,
				);
				const previous = findInput(channel?.inputDetails ?? [], appId);
				const started = device
					? await startCapture({
							channelId,
							source: { kind: "device", deviceUID: device.uid, firstChannel },
							sourceId: appId,
							displayName: `${device.name} · ${firstChannel}–${firstChannel + 1}`,
						})
					: await startCapture({ channelId, source: appSource(app) });
				if (previous && previous.streamId !== started.streamId)
					await stopCapture(channelId, previous.streamId);
			}, "caller"),
		[change],
	);

	return {
		channels,
		listenerCount,
		isLoadingChannels,
		error,
		dismissError,
		appOptions,
		addChannel,
		ensureChannel,
		removeChannel,
		renameChannel,
		setChannelTheme,
		addInput,
		addMicrophone,
		removeInput,
		setInputDevice,
	};
}
