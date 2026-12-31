import { type ReactNode, useCallback, useMemo } from "react";
import { useAvailableApps } from "../inputs/useAvailableApps";
import { ErrorBanner } from "../layout/ErrorBanner";
import { usePermissions } from "../recording-setup/permissions-context";
import { errorMessage } from "../requests/read-error";
import {
	type ChannelActions,
	ChannelActionsContext,
	type ChannelsState,
	ChannelsStateContext,
} from "./use-channels-context";
import { useChannels } from "./useChannels";

export function ChannelsProvider({ children }: { children: ReactNode }) {
	const permissions = usePermissions();
	const blocked = permissions?.blocked ?? false;
	const refreshKey = permissions?.refreshKey ?? 0;
	const reportError = permissions?.reportError;
	const { availableApps, isLoadingApps, refreshApps } = useAvailableApps({
		blocked,
		refreshKey,
		reportError,
	});

	const {
		channels,
		error,
		dismissError,
		listenerCount,
		appOptions,
		isLoadingChannels,
		addChannel,
		ensureChannel,
		removeChannel,
		renameChannel,
		setChannelTheme,
		addInput: startInput,
		removeInput,
		setInputDevice,
		addMicrophone,
	} = useChannels(availableApps);

	const addInput = useCallback(
		async (channelId: string, appId: string) => {
			if (blocked) return;
			try {
				await startInput(channelId, appId);
			} catch (failure) {
				reportError?.(
					errorMessage(failure, "Could not start capture. Try again."),
				);
			}
		},
		[blocked, startInput, reportError],
	);

	const state = useMemo<ChannelsState>(
		() => ({
			channels,
			listenerCount,
			appOptions,
			isLoadingApps: isLoadingApps || isLoadingChannels,
		}),
		[channels, listenerCount, appOptions, isLoadingApps, isLoadingChannels],
	);

	const actions = useMemo<ChannelActions>(
		() => ({
			addChannel,
			ensureChannel,
			removeChannel,
			renameChannel,
			setChannelTheme,
			refreshApps,
			addInput,
			removeInput,
			setInputDevice,
			addMicrophone,
		}),
		[
			addChannel,
			ensureChannel,
			removeChannel,
			renameChannel,
			setChannelTheme,
			refreshApps,
			addInput,
			removeInput,
			setInputDevice,
			addMicrophone,
		],
	);

	return (
		<ChannelActionsContext.Provider value={actions}>
			<ChannelsStateContext.Provider value={state}>
				<ErrorBanner
					errors={error ? [{ code: "channel_update", message: error }] : []}
					onDismiss={dismissError}
				/>
				{children}
			</ChannelsStateContext.Provider>
		</ChannelActionsContext.Provider>
	);
}
