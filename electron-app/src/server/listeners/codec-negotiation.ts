import type { TimelineAudioCodec } from "../../shared/timeline-protocol";

const SUPPORTED_CODECS = ["opus", "pcm"];

export function pickSubscriptionCodec(
	codecs: unknown,
	isOpusReady: () => boolean,
): TimelineAudioCodec {
	if (!Array.isArray(codecs)) return "pcm";
	const preferred = codecs
		.map((codec) => String(codec).toLowerCase())
		.find((codec) => SUPPORTED_CODECS.includes(codec));
	return preferred === "opus" && isOpusReady() ? "opus" : "pcm";
}
