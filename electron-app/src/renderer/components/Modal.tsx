import {
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
} from "react";
import { createPortal } from "react-dom";

export interface ModalProps {
	onClose: () => void;
	className: string;
	children: ReactNode;
	label?: string;
	labelledBy?: string;
	testId?: string;
	initialFocus?: RefObject<HTMLElement | null>;
}

function isOutside(element: Element, { clientX, clientY }: MouseEvent) {
	const bounds = element.getBoundingClientRect();
	return (
		clientX < bounds.left ||
		clientX > bounds.right ||
		clientY < bounds.top ||
		clientY > bounds.bottom
	);
}

export function Modal({
	onClose,
	className,
	children,
	label,
	labelledBy,
	testId,
	initialFocus,
}: ModalProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const latestOnClose = useRef(onClose);

	useEffect(() => {
		latestOnClose.current = onClose;
	});

	useLayoutEffect(() => {
		const element = dialog.current;
		if (!element) return;
		const opener = document.activeElement;
		const close = () => latestOnClose.current();
		const closedByBrowser = () => {
			if (!element.open) close();
		};
		const closeFromBackdrop = (event: MouseEvent) => {
			if (event.target === element && isOutside(element, event)) close();
		};
		element.addEventListener("close", closedByBrowser);
		element.addEventListener("click", closeFromBackdrop);
		element.showModal();
		initialFocus?.current?.focus();
		return () => {
			element.removeEventListener("close", closedByBrowser);
			element.removeEventListener("click", closeFromBackdrop);
			element.close();
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		};
	}, [initialFocus]);

	return createPortal(
		<dialog
			ref={dialog}
			aria-label={label}
			aria-labelledby={labelledBy}
			data-testid={testId}
			className={`m-auto p-0 text-on-surface no-drag ${className}`}
		>
			{children}
		</dialog>,
		document.body,
	);
}
