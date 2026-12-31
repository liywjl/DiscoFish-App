import { LogoMark } from "../ui/LogoMark";

export function NoChannelsMessage() {
	return (
		<div
			className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center"
			data-testid="no-channels-message"
		>
			<LogoMark className="mb-2 h-16 w-16 rounded-2xl opacity-80" />
			<p className="font-display text-lg font-semibold text-on-surface">
				Waiting for the host
			</p>
			<p className="font-sans text-sm text-on-surface-variant">
				Channels appear here as soon as the host starts one.
			</p>
		</div>
	);
}
