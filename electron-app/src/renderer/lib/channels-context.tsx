import { type ReactNode, useCallback, useMemo } from "react";
import { ErrorBanner } from "../components/ErrorBanner";
import { useAvailableWindows } from "../hooks/useAvailableWindows";
import { useChannels } from "../hooks/useChannels";
import { usePermissions } from "./permissions-context";
import { errorMessage } from "./read-error";
import {
	type ChannelActions,
	ChannelActionsContext,
	type ChannelsState,
	ChannelsStateContext,
} from "./use-channels-context";

export function ChannelsProvider({ children }: { children: ReactNode }) {
	const permissions = usePermissions();
	const blocked = permissions?.blocked ?? false;
	const refreshKey = permissions?.refreshKey ?? 0;
	const reportError = permissions?.reportError;
	const {
		availableWindows,
		isLoadingInputs,
		refreshWindows: refreshInputs,
	} = useAvailableWindows({
		blocked,
		refreshKey,
		reportError,
	});

	const {
		channels,
		error,
		dismissError,
		listenerCount,
		availableInputOptions,
		isLoadingChannels,
		addChannel,
		ensureChannel,
		removeChannel,
		renameChannel,
		setChannelTheme,
		addInput: addWindowInput,
		removeInput,
		setInputDevice,
		addMicrophone,
	} = useChannels(availableWindows);

	const addInput = useCallback(
		async (channelId: string, sourceId: string) => {
			if (blocked) return;
			try {
				await addWindowInput(channelId, sourceId);
			} catch (failure) {
				reportError?.(
					errorMessage(failure, "Could not start capture. Try again."),
				);
			}
		},
		[blocked, addWindowInput, reportError],
	);

	const state = useMemo<ChannelsState>(
		() => ({
			channels,
			listenerCount,
			availableInputOptions,
			isLoadingInputs: isLoadingInputs || isLoadingChannels,
		}),
		[
			channels,
			listenerCount,
			availableInputOptions,
			isLoadingInputs,
			isLoadingChannels,
		],
	);

	const actions = useMemo<ChannelActions>(
		() => ({
			addChannel,
			ensureChannel,
			removeChannel,
			renameChannel,
			setChannelTheme,
			refreshInputs,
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
			refreshInputs,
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
