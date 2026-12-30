import { useCallback, useEffect, useState } from "react";
import { hostFetch } from "../lib/host-api";
import { errorMessage, readError } from "../lib/read-error";
import type { AppMetaPayload } from "../lib/types";

const APP_META_ERROR = "Failed to load app info";

export function useAppMeta() {
	const [meta, setMeta] = useState<AppMetaPayload | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const res = await hostFetch("/api/host/app-meta");
			if (!res.ok) throw new Error(await readError(res, APP_META_ERROR));
			setMeta((await res.json()) as AppMetaPayload);
		} catch (failure) {
			setError(errorMessage(failure, APP_META_ERROR));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	return { meta, loading, error, refresh };
}
