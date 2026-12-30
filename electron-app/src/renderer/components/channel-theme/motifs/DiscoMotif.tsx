import { Sparkle } from "../creatures/Sparkle";

export function DiscoMotif() {
	return (
		<>
			<path d="M200 0V58" stroke="currentColor" />
			<circle cx="200" cy="153" r="92" fill="currentColor" />
			<g fill="none" stroke="var(--sea)" strokeWidth="3">
				<ellipse cx="200" cy="153" rx="66" ry="92" />
				<ellipse cx="200" cy="153" rx="27" ry="92" />
				<path d="M115 118H285M108 153H292M115 187H285M141 222H259M141 83H259" />
			</g>
			<path
				d="M175 84H197V115H171ZM204 155H225V185H203ZM148 189H171V213H153Z"
				fill="var(--pop)"
			/>
			<g className="rotate">
				<Sparkle x={76} y={104} size={21} />
				<Sparkle x={323} y={210} size={25} />
				<Sparkle x={297} y={51} size={10} />
			</g>
		</>
	);
}
