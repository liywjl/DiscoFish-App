import type { ComponentType } from "react";
import type { ChannelTheme } from "../../../../shared/channel-themes";
import { AnglerMotif } from "./AnglerMotif";
import { BiolumeMotif } from "./BiolumeMotif";
import { ChartMotif } from "./ChartMotif";
import { CrabMotif } from "./CrabMotif";
import { CurrentMotif } from "./CurrentMotif";
import { DiscoMotif } from "./DiscoMotif";
import { JellyMotif } from "./JellyMotif";
import { KrakenMotif } from "./KrakenMotif";
import { LagoonMotif } from "./LagoonMotif";
import { MoonMotif } from "./MoonMotif";
import { NautilusMotif } from "./NautilusMotif";
import { PoolMotif } from "./PoolMotif";
import { ReefMotif } from "./ReefMotif";
import { RivieraMotif } from "./RivieraMotif";
import { SailMotif } from "./SailMotif";
import { SardinesMotif } from "./SardinesMotif";
import { ShellMotif } from "./ShellMotif";
import { SonarMotif } from "./SonarMotif";
import { SunsetMotif } from "./SunsetMotif";
import { SurfMotif } from "./SurfMotif";

export const motifs: Record<ChannelTheme["id"], ComponentType> = {
	jelly: JellyMotif,
	sardines: SardinesMotif,
	sunset: SunsetMotif,
	sonar: SonarMotif,
	reef: ReefMotif,
	disco: DiscoMotif,
	pool: PoolMotif,
	kraken: KrakenMotif,
	chart: ChartMotif,
	moon: MoonMotif,
	surf: SurfMotif,
	biolume: BiolumeMotif,
	sail: SailMotif,
	shell: ShellMotif,
	current: CurrentMotif,
	angler: AnglerMotif,
	nautilus: NautilusMotif,
	lagoon: LagoonMotif,
	crab: CrabMotif,
	riviera: RivieraMotif,
};
