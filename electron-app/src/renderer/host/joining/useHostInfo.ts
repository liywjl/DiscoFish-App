import { createContext, useContext } from "react";
import type { HostInfo } from "../../../shared/host-payloads";

interface HostInfoState {
	info: HostInfo | null;
	isLoaded: boolean;
	refresh: () => void;
}

export const HostInfoContext = createContext<HostInfoState>({
	info: null,
	isLoaded: false,
	refresh: () => {},
});

export const useHostInfo = () => useContext(HostInfoContext);
