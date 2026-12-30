const UNTITLED_CHANNEL_NAME = "Untitled channel";

export function normalizeChannelName(draft: string) {
	return draft.trim() || UNTITLED_CHANNEL_NAME;
}
