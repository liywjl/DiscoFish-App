import type { ReactNode } from "react";
import {
	ModalCloseButton,
	type ModalCloseButtonProps,
} from "./ModalCloseButton";

interface ModalHeaderProps {
	className: string;
	children: ReactNode;
	close: ModalCloseButtonProps;
}

export function ModalHeader({ className, children, close }: ModalHeaderProps) {
	return (
		<header className={className}>
			{children}
			<ModalCloseButton {...close} />
		</header>
	);
}
