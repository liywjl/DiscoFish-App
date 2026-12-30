import type { ChannelTheme } from "../../../shared/channel-themes";
import { ChannelArtwork } from "../channel-theme/ChannelArtwork";
import { MaterialIcon } from "../MaterialIcon";

const TILE =
	"flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl";

interface NowPlayingTileProps {
	colour?: string;
	theme?: ChannelTheme;
}

export function NowPlayingTile({ colour, theme }: NowPlayingTileProps) {
	if (theme)
		return (
			<span className={TILE} aria-hidden="true">
				<ChannelArtwork theme={theme} />
			</span>
		);
	if (colour)
		return (
			<span
				className={TILE}
				style={{ backgroundColor: colour }}
				aria-hidden="true"
			/>
		);
	return (
		<span
			className={`${TILE} bg-surface-highest text-on-surface-variant`}
			aria-hidden="true"
		>
			<MaterialIcon name="graphic_eq" className="text-2xl" />
		</span>
	);
}
