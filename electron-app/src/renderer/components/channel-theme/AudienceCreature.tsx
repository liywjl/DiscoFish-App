import type { ChannelTheme } from "../../../shared/channel-themes";
import { Crab } from "./creatures/Crab";
import { Fish } from "./creatures/Fish";
import { Jellyfish } from "./creatures/Jellyfish";
import { Motif } from "./Motif";

export function AudienceCreature({ theme }: { theme: ChannelTheme }) {
	switch (theme.id) {
		case "jelly":
			return <Jellyfish />;
		case "crab":
			return <Crab />;
		case "sonar":
		case "reef":
		case "sardines":
			return <Fish x={200} y={150} scale={1.6} />;
		default:
			return <Motif theme={theme} />;
	}
}
