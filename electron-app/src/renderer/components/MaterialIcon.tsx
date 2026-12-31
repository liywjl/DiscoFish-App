import { type MaterialIconName, materialIcons } from "../lib/material-icons";

export function MaterialIcon({
	name,
	className = "",
}: {
	name: MaterialIconName;
	className?: string;
}) {
	return (
		<svg
			className={`material-icon ${className}`}
			viewBox="0 -960 960 960"
			aria-hidden="true"
		>
			<path d={materialIcons[name]} />
		</svg>
	);
}
