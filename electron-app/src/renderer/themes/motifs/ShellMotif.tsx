export function ShellMotif() {
	return (
		<g className="sway">
			<path
				d="M183 261C156 231 41 169 64 125Q50 81 98 68Q112 28 156 49Q191 15 225 45Q266 26 288 67Q338 68 333 115Q364 149 319 188L220 261Z"
				fill="currentColor"
			/>
			<g stroke="var(--pop)" strokeWidth="3" fill="none">
				{[83, 115, 153, 196, 237, 275, 315].map((x, i) => (
					<path
						key={x}
						d={`M202 255Q${x} 164 ${x} ${70 + Math.abs(i - 3) * 12}`}
					/>
				))}
			</g>
			<path d="M180 253L173 274H230L220 252Z" fill="var(--pop)" />
		</g>
	);
}
