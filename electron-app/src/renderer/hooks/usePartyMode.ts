import { useCallback, useEffect, useRef, useState } from "react";

// DOM fullscreen can finish before the native Mac window animation. Reopens
// during this interval use viewport mode instead of starting another transition.
const FULLSCREEN_SETTLE_MS = 1500;

export function usePartyMode() {
	const [isOpen, setIsOpen] = useState(false);
	const containerRef = useRef<HTMLDivElement>(null);
	const openRef = useRef(false);
	const ownedFullscreen = useRef(false);
	const exitingFullscreen = useRef(false);
	const fullscreenRetryAt = useRef(0);
	const previousFocus = useRef<HTMLElement | null>(null);
	const deferFullscreen = useCallback(() => {
		fullscreenRetryAt.current = performance.now() + FULLSCREEN_SETTLE_MS;
	}, []);

	const exitOwnedFullscreen = useCallback(
		(container = containerRef.current) => {
			ownedFullscreen.current = false;
			if (
				exitingFullscreen.current ||
				!container ||
				document.fullscreenElement !== container ||
				!document.exitFullscreen
			)
				return;
			exitingFullscreen.current = true;
			deferFullscreen();
			void document
				.exitFullscreen()
				.catch(() => {})
				.finally(() => {
					exitingFullscreen.current = false;
					deferFullscreen();
				});
		},
		[deferFullscreen],
	);

	const close = useCallback(() => {
		openRef.current = false;
		setIsOpen(false);
		exitOwnedFullscreen();
	}, [exitOwnedFullscreen]);

	useEffect(() => {
		if (!isOpen) previousFocus.current?.focus();
	}, [isOpen]);

	const open = useCallback(() => {
		previousFocus.current = document.activeElement as HTMLElement | null;
		openRef.current = true;
		setIsOpen(true);
		const container = containerRef.current;
		if (
			exitingFullscreen.current ||
			performance.now() < fullscreenRetryAt.current ||
			!container?.requestFullscreen
		)
			return;
		try {
			void container
				.requestFullscreen()
				.then(() => {
					if (!openRef.current && document.fullscreenElement === container) {
						exitOwnedFullscreen(container);
					}
				})
				.catch(() => {});
		} catch {
			// Older WebViews may expose the API but reject the call synchronously.
		}
	}, [exitOwnedFullscreen]);

	useEffect(() => {
		const container = containerRef.current;
		const onFullscreenChange = () => {
			if (!document.fullscreenElement) deferFullscreen();
			if (exitingFullscreen.current) return;
			if (document.fullscreenElement === container) {
				ownedFullscreen.current = true;
			} else if (ownedFullscreen.current) {
				ownedFullscreen.current = false;
				close();
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape" && openRef.current) close();
		};
		document.addEventListener("fullscreenchange", onFullscreenChange);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			openRef.current = false;
			document.removeEventListener("fullscreenchange", onFullscreenChange);
			document.removeEventListener("keydown", onKeyDown);
			exitOwnedFullscreen(container);
		};
	}, [close, deferFullscreen, exitOwnedFullscreen]);

	return { isOpen, containerRef, open, close };
}
