import { Jellyfish } from "../creatures/Jellyfish";
import { Sparkle } from "../creatures/Sparkle";
import { sequence } from "../sequence";

export function JellyMotif() {
	return (
		<>
			{sequence(7).map((i) => (
				<circle
					key={i}
					cx={40 + i * 54}
					cy={40 + (i % 3) * 55}
					r={2 + (i % 3)}
					fill="var(--pop)"
					opacity=".6"
				/>
			))}
			<g className="float">
				<Jellyfish />
			</g>
			<Sparkle x={316} y={208} />
		</>
	);
}
