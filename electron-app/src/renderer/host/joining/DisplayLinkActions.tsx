import { useRef, useState } from "react";

interface DisplayLinkActionsProps {
	displayUrl: string;
	disabled: boolean;
}

export function DisplayLinkActions({
	displayUrl,
	disabled,
}: DisplayLinkActionsProps) {
	const [feedback, setFeedback] = useState({ url: "", message: "" });
	const urlInput = useRef<HTMLInputElement>(null);
	const message = feedback.url === displayUrl ? feedback.message : "";

	async function copyDisplayLink() {
		try {
			await navigator.clipboard.writeText(displayUrl);
			setFeedback({ url: displayUrl, message: "Display link copied." });
		} catch {
			urlInput.current?.focus();
			urlInput.current?.select();
			setFeedback({
				url: displayUrl,
				message: "Couldn’t copy automatically. Copy the selected link below.",
			});
		}
	}

	return (
		<>
			<div className="mt-4 flex gap-2">
				<button
					type="button"
					className="btn-primary flex-1 text-xs"
					disabled={!displayUrl || disabled}
					onClick={copyDisplayLink}
				>
					Copy display link
				</button>
				{displayUrl ? (
					<a
						href={displayUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="btn-secondary flex-1 text-center text-xs"
					>
						Open display
					</a>
				) : (
					<button
						type="button"
						disabled
						className="btn-secondary flex-1 text-xs opacity-40"
					>
						Open display
					</button>
				)}
			</div>
			<p role="status" className="mt-2 min-h-4 text-[11px] text-primary">
				{message}
			</p>
			{displayUrl && (
				<input
					ref={urlInput}
					aria-label="QR display link"
					readOnly
					value={displayUrl}
					onFocus={(event) => event.target.select()}
					className="mt-1 w-full rounded bg-surface-lowest px-2 py-1.5 text-[11px] text-on-surface-variant"
				/>
			)}
		</>
	);
}
