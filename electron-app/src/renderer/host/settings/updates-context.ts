import { createContext, useContext } from "react";
import type { UpdateStatus } from "../../../shared/updates";

export interface UpdatesContextValue {
	status: UpdateStatus | null;
	checking: boolean;
	checkForUpdates: () => Promise<void>;
}

export const UpdatesContext = createContext<UpdatesContextValue | null>(null);

export function useUpdates() {
	return useContext(UpdatesContext);
}
