import { sequence } from "../sequence";

export function BiolumeMotif() {
	return (
		<>
			{sequence(35).map((i) => (
				<g
					key={i}
					className="breathe"
					style={{ animationDelay: `${i * -0.3}s` }}
				>
					<circle
						cx={20 + ((i * 67) % 365)}
						cy={20 + ((i * 43) % 260)}
						r={5 + (i % 9)}
						fill="currentColor"
						opacity=".08"
					/>
					<circle
						cx={20 + ((i * 67) % 365)}
						cy={20 + ((i * 43) % 260)}
						r={1 + (i % 3)}
						fill="currentColor"
					/>
				</g>
			))}
			<g fill="none" stroke="var(--pop)" opacity=".5">
				<path d="M39 192L101 114L159 156L227 79L303 130L372 53" />
				<circle cx="227" cy="79" r="23" />
			</g>
		</>
	);
}
