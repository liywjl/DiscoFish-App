import { type CSSProperties, memo, useEffect, useRef, useState } from "react";
import { Audience } from "./Audience";
import { audienceCapacity, companionCount } from "./audience-layout";
import { Motif } from "./Motif";
import "./channel-theme.css";
import type { ChannelTheme } from "../../../shared/channel-themes";

export const ChannelArtwork = memo(function ChannelArtwork({
	theme,
	active = false,
	listenerCount = 1,
}: {
	theme: ChannelTheme;
	active?: boolean;
	listenerCount?: number;
}) {
	const artworkRef = useRef<HTMLDivElement>(null);
	const [capacity, setCapacity] = useState(10);
	useEffect(() => {
		const artwork = artworkRef.current;
		if (!artwork || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => {
			setCapacity(
				audienceCapacity(entry.contentRect.width, entry.contentRect.height),
			);
		});
		observer.observe(artwork);
		return () => observer.disconnect();
	}, []);
	const companions = companionCount(theme.id, listenerCount, capacity);
	const palette = {
		"--sea": theme.background,
		"--ink": theme.ink,
		"--pop": theme.accent,
	} as CSSProperties;
	return (
		<div
			ref={artworkRef}
			className={`channel-artwork ${active ? "channel-artwork-active" : ""}`}
			style={palette}
		>
			<Audience theme={theme} count={companions} />
			<svg className="channel-motif" viewBox="0 0 400 300" aria-hidden="true">
				<Motif theme={theme} />
			</svg>
		</div>
	);
});
