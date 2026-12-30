/** IPC channel names shared between the main process and the sandboxed preload. */

/**
 * Synchronous request for the per-launch control token. Synchronous so the
 * preload can expose the token as a plain value and `hostFetch` stays a normal
 * fetch wrapper; it costs one blocking round-trip once, at preload time.
 */
export const CONTROL_TOKEN_CHANNEL = "discofish:control-token";
export const SYSTEM_ACTION_CHANNEL = "discofish:system-action";

export const SUPPORT_SAVE_CHANNEL = "discofish:save-support-report";

export const AUTOMATION_CHANNEL = "discofish:automation";
