import type { ChannelTheme } from "../../../shared/channel-themes";
import { motifs } from "./motifs";

export function Motif({ theme }: { theme: ChannelTheme }) {
	const ThemeMotif = motifs[theme.id];
	return <ThemeMotif />;
}
