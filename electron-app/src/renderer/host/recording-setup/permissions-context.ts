import { createContext, useContext } from "react";
import type {
	CapturePermissionStatus,
	SettingsDestination,
} from "../../../shared/permissions";

export interface PermissionsState {
	status: CapturePermissionStatus;
	checking: boolean;
	busy: boolean;
	requested: boolean;
	settingsOpened: boolean;
	blocked: boolean;
	issue: string | null;
	development: boolean;
	settingsTitle: string;
	refreshKey: number;
	setupOpen: boolean;
	showSetup: () => void;
	closeSetup: () => void;
	refresh: () => Promise<void>;
	request: () => Promise<void>;
	openSettings: (destination: SettingsDestination) => Promise<void>;
	restart: () => Promise<void>;
	reportError: (message: string) => void;
}

export const PermissionsContext = createContext<PermissionsState | null>(null);
export const usePermissions = () => useContext(PermissionsContext);
