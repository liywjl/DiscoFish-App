import { sequence } from "../sequence";

export function LagoonMotif() {
	return (
		<>
			<g fill="none" stroke="currentColor" opacity=".35">
				{sequence(6).map((i) => (
					<ellipse
						key={i}
						className="breathe"
						cx="205"
						cy="159"
						rx={85 + i * 25}
						ry={48 + i * 20}
						style={{ animationDelay: `${-i}s` }}
					/>
				))}
			</g>
			<path
				d="M98 164C64 126 128 77 175 113C213 135 257 72 302 107C358 153 275 218 239 196C195 169 156 220 98 164"
				fill="var(--pop)"
			/>
			<path
				d="M119 157C91 138 139 111 172 135C213 159 257 104 286 124C316 155 261 186 237 173C189 149 157 195 119 157"
				fill="currentColor"
			/>
		</>
	);
}
