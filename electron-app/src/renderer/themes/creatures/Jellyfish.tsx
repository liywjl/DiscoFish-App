import { sequence } from "../sequence";

export function Jellyfish() {
	return (
		<g>
			{sequence(7).map((i) => (
				<path
					key={i}
					className="jelly-tentacle"
					style={{ animationDelay: `${i * -0.35}s` }}
					d={`M${134 + i * 22} 150 C${105 + i * 22} 195 ${182 + i * 17} 209 ${145 + i * 20} 272`}
					fill="none"
					stroke="currentColor"
					strokeWidth={i % 2 ? 4 : 8}
					opacity=".65"
				/>
			))}
			<path
				d="M104 158C101 21 296 21 294 158Q266 179 247 157Q224 180 201 157Q175 180 153 157Q129 178 104 158"
				fill="currentColor"
			/>
			<path
				d="M127 123C141 50 240 52 268 124"
				fill="none"
				stroke="var(--sea)"
				strokeWidth="3"
			/>
			<ellipse
				cx="174"
				cy="92"
				rx="13"
				ry="22"
				fill="var(--sea)"
				opacity=".22"
				transform="rotate(40 174 92)"
			/>
		</g>
	);
}
