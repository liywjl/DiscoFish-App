import { useCopiedFeedback } from "../../hooks/useCopiedFeedback";

async function shareNatively(shareUrl: string) {
	if (!navigator.share) return false;
	try {
		await navigator.share({
			title: "DiscoFish",
			text: "Join my silent disco",
			url: shareUrl,
		});
		return true;
	} catch {
		// User dismissed or share failed — fall through to clipboard.
		return false;
	}
}

export function ShareLink({ shareUrl }: { shareUrl: string | null }) {
	const [copied, setCopied] = useCopiedFeedback();

	async function share() {
		if (!shareUrl) return;
		if (await shareNatively(shareUrl)) return;
		try {
			await navigator.clipboard.writeText(shareUrl);
			setCopied(true);
		} catch {
			setCopied(false);
		}
	}

	return (
		<div className="min-w-0 flex-1 flex flex-col gap-2">
			<div className="text-[11px] font-mono text-on-surface-variant break-all select-text">
				{shareUrl || "Pairing link unavailable"}
			</div>
			<button
				type="button"
				onClick={share}
				disabled={!shareUrl}
				className="btn-primary text-xs px-3 py-2 disabled:opacity-50"
				data-testid="share-link-button"
			>
				{copied ? "Copied!" : "Share link"}
			</button>
		</div>
	);
}
