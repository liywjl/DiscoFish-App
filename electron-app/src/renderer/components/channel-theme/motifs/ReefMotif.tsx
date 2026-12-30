import { Fish } from "../creatures/Fish";

export function ReefMotif() {
	return (
		<>
			<g
				className="sway"
				fill="none"
				stroke="currentColor"
				strokeWidth="19"
				strokeLinecap="round"
			>
				<path d="M118 320V119M118 220Q51 216 57 163M118 185Q178 184 176 107M118 156Q80 139 82 96M118 246Q185 257 201 208" />
				<path d="M298 315V171M298 241Q243 217 247 181M298 203Q348 194 343 148" />
			</g>
			<g fill="var(--pop)">
				<circle cx="286" cy="70" r="33" />
				<circle cx="328" cy="100" r="9" />
				<circle cx="219" cy="67" r="6" />
			</g>
			<g style={{ color: "var(--pop)" }}>
				<Fish x={220} y={138} scale={0.55} />
			</g>
		</>
	);
}
