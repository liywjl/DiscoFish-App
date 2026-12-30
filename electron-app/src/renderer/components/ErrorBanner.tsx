export type ServerError = {
	code: string;
	message: string;
};

const ERROR_LABELS: Record<string, string> = {
	audio_helper_missing: "Audio Capture Unavailable",
	audio_helper_crash: "Audio Capture Crashed",
	capture_resume_failed: "Inputs Not Restarted",
	port_conflict: "Port Conflict",
	p2p_error: "P2P Connection Issue",
	backpressure_disconnect: "Connection Lost",
};

export function ErrorBanner({
	errors,
	onDismiss,
}: {
	errors: ServerError[];
	onDismiss: (code: string) => void;
}) {
	if (errors.length === 0) return null;

	return (
		<div className="flex flex-col gap-2 px-4 py-2">
			{errors.map((err) => (
				<div
					key={err.code}
					className="flex items-center gap-3 rounded-md bg-error/15 border border-error/30 px-4 py-3 text-sm text-on-surface"
					role="alert"
				>
					<span className="material-symbols-outlined text-error text-lg">
						error
					</span>
					<div className="flex-1 min-w-0">
						<span className="font-semibold text-error">
							{ERROR_LABELS[err.code] ?? "Error"}
						</span>
						<span className="ml-2 text-on-surface-variant">{err.message}</span>
					</div>
					<button
						type="button"
						onClick={() => onDismiss(err.code)}
						className="text-on-surface-variant hover:text-on-surface transition-colors shrink-0"
						aria-label="Dismiss"
					>
						<span className="material-symbols-outlined text-lg">close</span>
					</button>
				</div>
			))}
		</div>
	);
}
