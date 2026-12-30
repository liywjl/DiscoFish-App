import type { TimelineAudioCodec } from "../../../shared/timeline-protocol";

/**
 * Pick the audio codec for a subscription from the client's
 * preference-ordered `codecs` list. Clients that send no list (legacy) get
 * pcm, exactly as before codec negotiation existed.
 */
export function pickSubscriptionCodec(
	codecs: unknown,
	opusReady: boolean,
): TimelineAudioCodec {
	if (!Array.isArray(codecs)) return "pcm";
	for (const entry of codecs) {
		const codec = String(entry).toLowerCase();
		if (codec === "opus") {
			if (opusReady) return "opus";
			continue;
		}
		if (codec === "pcm" || codec === "pcm-f32") return "pcm";
	}
	return "pcm";
}

/** True when the client's codecs list mentions opus at all. */
export function offersOpus(codecs: unknown): boolean {
	return (
		Array.isArray(codecs) &&
		codecs.some((entry) => String(entry).toLowerCase() === "opus")
	);
}
