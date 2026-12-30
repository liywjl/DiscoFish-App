import { useId } from "react";
import type { ChannelTheme } from "../../../shared/channel-themes";
import { AudienceCreature } from "./AudienceCreature";
import { companionPlacement } from "./audience-layout";
import { sequence } from "./sequence";

export function Audience({
	theme,
	count,
}: {
	theme: ChannelTheme;
	count: number;
}) {
	const creatureId = useId();
	if (count === 0) return null;
	return (
		<svg className="audience" viewBox="0 0 400 300" aria-hidden="true">
			<defs>
				<g id={creatureId}>
					<AudienceCreature theme={theme} />
				</g>
			</defs>
			{sequence(count).map((index) => {
				const placement = companionPlacement(index);
				return (
					<g
						key={index}
						data-companion=""
						opacity={placement.opacity}
						transform={`translate(${placement.x} ${placement.y}) rotate(${placement.angle}) scale(${placement.direction * placement.scale} ${placement.scale})`}
					>
						<g
							className="audience-drift"
							style={{
								animationDelay: `${-index * 1.7}s`,
								animationDuration: `${12 + (index % 7)}s`,
							}}
						>
							<use href={`#${creatureId}`} x={-200} y={-150} />
						</g>
					</g>
				);
			})}
		</svg>
	);
}
