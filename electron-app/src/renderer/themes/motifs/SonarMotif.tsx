import { Fish } from "../creatures/Fish";

export function SonarMotif() {
	return (
		<>
			<g fill="none" stroke="currentColor" opacity=".5">
				{[40, 75, 110, 145, 180].map((r) => (
					<circle key={r} cx="200" cy="150" r={r} />
				))}
				<path d="M0 150H400M200 0V300" />
			</g>
			<g className="rotate">
				<path
					d="M200 150L330 36A173 173 0 0 1 373 150Z"
					fill="currentColor"
					opacity=".12"
				/>
				<path d="M200 150L330 36" stroke="currentColor" strokeWidth="3" />
			</g>
			<circle
				className="ripple"
				cx="200"
				cy="150"
				r="40"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
			/>
			<circle cx="200" cy="150" r="7" fill="currentColor" />
			<circle cx="278" cy="210" r="6" fill="currentColor" />
			<Fish x={130} y={90} scale={0.38} />
		</>
	);
}
