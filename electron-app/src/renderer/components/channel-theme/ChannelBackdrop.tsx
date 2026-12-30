import type { ChannelTheme } from "../../../shared/channel-themes";
import { ChannelArtwork } from "./ChannelArtwork";

export function ChannelBackdrop({
	theme,
	listenerCount,
	isPlaying,
}: {
	theme: ChannelTheme;
	listenerCount: number;
	isPlaying: boolean;
}) {
	return (
		<div
			className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
			aria-hidden="true"
			data-testid="channel-backdrop"
			data-theme={theme.id}
		>
			<ChannelArtwork
				theme={theme}
				active={isPlaying}
				listenerCount={listenerCount}
			/>
			<div className="absolute inset-0 bg-[linear-gradient(180deg,#080b18e6_0%,#080b1833_40%,#080b1866_65%,#080b18e6_100%)]" />
		</div>
	);
}
