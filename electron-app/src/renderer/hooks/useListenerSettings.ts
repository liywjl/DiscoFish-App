import { useEffect, useState } from "react";
import { hostFetch } from "../lib/host-api";

const LISTENER_SETTINGS_URL = "/api/host/listener-settings";

async function readAnimatedThemes(response: Response) {
	const data = await response.json();
	return data.animatedThemes === true;
}

export function useListenerSettings() {
	const [animatedThemes, setAnimatedThemes] = useState(false);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		void hostFetch(LISTENER_SETTINGS_URL)
			.then(async (res) => {
				if (!res.ok) throw new Error("Could not load listener settings");
				const enabled = await readAnimatedThemes(res);
				if (!cancelled) setAnimatedThemes(enabled);
			})
			.catch(() => {
				if (!cancelled)
					setError(
						"Could not load listener settings. Reopen settings to retry.",
					);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	async function changeAnimatedThemes(enabled: boolean) {
		setSaving(true);
		setError(null);
		try {
			const res = await hostFetch(LISTENER_SETTINGS_URL, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ animatedThemes: enabled }),
			});
			if (!res.ok) throw new Error("Could not save listener settings");
			setAnimatedThemes(await readAnimatedThemes(res));
		} catch {
			setError("Could not save listener settings. Try again.");
		} finally {
			setSaving(false);
		}
	}

	return { animatedThemes, loading, saving, error, changeAnimatedThemes };
}
