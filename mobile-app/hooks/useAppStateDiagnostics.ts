import { useEffect } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { mobileDiagnostics } from "../lib/diagnostics";

const RECORDED_APP_STATES = ["active", "background", "inactive"] as const;

type RecordedAppState = (typeof RECORDED_APP_STATES)[number];

function isRecordedAppState(state: AppStateStatus): state is RecordedAppState {
	return (RECORDED_APP_STATES as readonly string[]).includes(state);
}

export function useAppStateDiagnostics() {
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			if (isRecordedAppState(state)) {
				mobileDiagnostics.record(`mobile.${state}`);
			}
		});
		return () => subscription.remove();
	}, []);
}
