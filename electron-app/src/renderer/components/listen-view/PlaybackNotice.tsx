import type {
	NoticeTone,
	PlaybackNoticeContent,
} from "../../lib/listen-status";

const TONE_STYLES: Record<NoticeTone, string> = {
	attention: "text-amber-300 bg-amber-500/10 border-amber-400/30",
	buffering: "text-sky-300 bg-sky-500/10 border-sky-400/30",
	unstable: "text-rose-300 bg-rose-500/10 border-rose-400/30",
};

export function PlaybackNotice({
	notice,
}: {
	notice: PlaybackNoticeContent | null;
}) {
	if (!notice) return null;
	return (
		<div
			className={`mb-2 shrink-0 rounded-xl border px-3 py-2 text-sm ${TONE_STYLES[notice.tone]}`}
			role="status"
			data-testid="sync-status"
		>
			{notice.message}
		</div>
	);
}
