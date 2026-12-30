import { Fish } from "../creatures/Fish";

export function SardinesMotif() {
	return (
		<g transform="rotate(-12 200 150)">
			<rect
				x="62"
				y="45"
				width="276"
				height="216"
				rx="47"
				fill="var(--pop)"
				stroke="currentColor"
				strokeWidth="7"
			/>
			<rect
				x="75"
				y="58"
				width="250"
				height="190"
				rx="35"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
			/>
			<g className="slide">
				<Fish x={204} y={102} scale={1.5} />
				<Fish x={204} y={154} scale={1.5} />
				<Fish x={204} y={206} scale={1.5} />
			</g>
			<path d="M292 58Q340 107 320 161L265 115Z" fill="currentColor" />
			<ellipse
				cx="298"
				cy="94"
				rx="9"
				ry="18"
				fill="var(--pop)"
				transform="rotate(-38 298 94)"
			/>
		</g>
	);
}
