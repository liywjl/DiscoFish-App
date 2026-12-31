import { createContext, useContext } from "react";

export interface ListenerSettingsContextValue {
	animatedThemes: boolean;
	loading: boolean;
	saving: boolean;
	error: string | null;
	reload: () => Promise<void>;
	changeAnimatedThemes: (enabled: boolean) => Promise<void>;
}

export const ListenerSettingsContext =
	createContext<ListenerSettingsContextValue | null>(null);

export function useListenerSettings() {
	const settings = useContext(ListenerSettingsContext);
	if (!settings)
		throw new Error(
			"useListenerSettings must be used inside ListenerSettingsProvider",
		);
	return settings;
}
