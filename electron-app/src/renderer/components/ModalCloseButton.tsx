import type { Ref } from "react";
import { MaterialIcon } from "./MaterialIcon";

export interface ModalCloseButtonProps {
	onClose: () => void;
	label?: string;
	className: string;
	iconClassName?: string;
	testId?: string;
	disabled?: boolean;
	buttonRef?: Ref<HTMLButtonElement>;
}

export function ModalCloseButton({
	onClose,
	label = "Close",
	className,
	iconClassName = "",
	testId,
	disabled,
	buttonRef,
}: ModalCloseButtonProps) {
	return (
		<button
			ref={buttonRef}
			type="button"
			className={className}
			onClick={onClose}
			aria-label={label}
			data-testid={testId}
			disabled={disabled}
		>
			<MaterialIcon name="close" className={iconClassName} />
		</button>
	);
}
