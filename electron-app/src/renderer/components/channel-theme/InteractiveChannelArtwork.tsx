import type { ChannelTheme } from "../../../shared/channel-themes";
import { useArtworkBoost } from "../../hooks/useArtworkBoost";
import { ChannelArtwork } from "./ChannelArtwork";

export function InteractiveChannelArtwork({
	theme,
	active,
	listenerCount,
}: {
	theme: ChannelTheme;
	active: boolean;
	listenerCount?: number;
}) {
	const { artwork, boost } = useArtworkBoost(active, theme.id);
	return (
		<button
			ref={artwork}
			type="button"
			className="channel-artwork-interactive"
			aria-label={`Speed up ${theme.name} animation`}
			disabled={!active}
			onClick={boost}
		>
			<ChannelArtwork
				theme={theme}
				active={active}
				listenerCount={listenerCount}
			/>
		</button>
	);
}
