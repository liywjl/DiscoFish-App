export function getAudioSubscriptionKey(
	channelId: string | null,
	streamId: string | null,
): string | null {
	if (channelId) return `channel:${channelId}`;
	if (streamId) return `stream:${streamId}`;
	return null;
}

export function shouldResetAudioForSubscriptionTransition(
	previousKey: string | null,
	nextKey: string | null,
): boolean {
	return nextKey !== null && previousKey !== nextKey;
}
