import { useThemeMotion } from "../../hooks/useThemeMotion";

function motionLabel(motionAllowed: boolean, reducedMotion: boolean) {
	if (reducedMotion) return "Animations off · reduced motion";
	return motionAllowed ? "Animations on" : "Animations off";
}

export function ThemeMotionToggle() {
	const { enabled, reducedMotion, motionAllowed, setEnabled } =
		useThemeMotion();

	return (
		<button
			type="button"
			role="switch"
			aria-label="Theme animations"
			aria-checked={motionAllowed}
			disabled={reducedMotion}
			className="channel-party-icon"
			title={motionLabel(motionAllowed, reducedMotion)}
			onClick={() => setEnabled(!enabled)}
		>
			<svg
				viewBox="0 0 32 32"
				width="28"
				height="28"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
			>
				<path d="M9 16c4-9 14-9 19 0-5 9-15 9-19 0Z" />
				<path d="m9 16-6-6v12l6-6Z" fill="currentColor" />
				<circle cx="22" cy="14" r="1" fill="currentColor" stroke="none" />
				<path d="m14 9 3-4 3 4M14 23l3 4 3-4" />
				{!motionAllowed && <path d="M4 4 28 28" strokeWidth="3" />}
			</svg>
		</button>
	);
}
