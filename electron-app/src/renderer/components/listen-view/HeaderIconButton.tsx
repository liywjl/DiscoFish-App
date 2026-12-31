import type { MaterialIconName } from "../../lib/material-icons";
import { MaterialIcon } from "../MaterialIcon";

export const HEADER_ICON_BUTTON =
	"flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-high hover:text-on-surface";

const ACCENT_ICON_BUTTON =
	"flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary/15 text-secondary transition-colors hover:bg-secondary/25";

const VARIANTS = {
	neutral: HEADER_ICON_BUTTON,
	accent: ACCENT_ICON_BUTTON,
};

interface HeaderIconButtonProps {
	icon: MaterialIconName;
	label: string;
	testId: string;
	onClick: () => void;
	variant?: keyof typeof VARIANTS;
}

export function HeaderIconButton({
	icon,
	label,
	testId,
	onClick,
	variant = "neutral",
}: HeaderIconButtonProps) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={label}
			title={label}
			data-testid={testId}
			className={VARIANTS[variant]}
		>
			<MaterialIcon name={icon} />
		</button>
	);
}
