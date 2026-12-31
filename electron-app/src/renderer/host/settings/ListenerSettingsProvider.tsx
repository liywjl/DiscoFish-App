import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { hostFetch } from "../../server-api/host-api";
import { ListenerSettingsContext } from "./listener-settings-context";

const LISTENER_SETTINGS_URL = "/api/host/listener-settings";

async function readAnimatedThemes(response: Response) {
	if (!response.ok) throw new Error("Listener settings request failed");
	const data = await response.json();
	return data.animatedThemes === true;
}

export function ListenerSettingsProvider({
	children,
}: {
	children: ReactNode;
}) {
	const [animatedThemes, setAnimatedThemes] = useState(false);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const reload = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			setAnimatedThemes(
				await readAnimatedThemes(await hostFetch(LISTENER_SETTINGS_URL)),
			);
		} catch {
			setError("Could not load listener settings. Reopen settings to retry.");
		} finally {
			setLoading(false);
		}
	}, []);

	const changeAnimatedThemes = useCallback(async (enabled: boolean) => {
		setSaving(true);
		setError(null);
		try {
			const response = await hostFetch(LISTENER_SETTINGS_URL, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ animatedThemes: enabled }),
			});
			setAnimatedThemes(await readAnimatedThemes(response));
		} catch {
			setError("Could not save listener settings. Try again.");
		} finally {
			setSaving(false);
		}
	}, []);

	useEffect(() => {
		void reload();
	}, [reload]);

	const settings = useMemo(
		() => ({
			animatedThemes,
			loading,
			saving,
			error,
			reload,
			changeAnimatedThemes,
		}),
		[animatedThemes, loading, saving, error, reload, changeAnimatedThemes],
	);

	return (
		<ListenerSettingsContext.Provider value={settings}>
			{children}
		</ListenerSettingsContext.Provider>
	);
}
