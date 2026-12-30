import { useEffect, useRef } from "react";
import { useScreenWakeLock } from "../../hooks/useScreenWakeLock";
import { isNativeApp } from "../../lib/native-app";
import { LogoMark } from "../LogoMark";
import { MaterialIcon } from "../MaterialIcon";
import type { PartyDisplayProps } from "./types";

export function PartyDisplay({
	channel,
	themeName,
	background,
	foreground,
	tools,
	artwork,
	statusText,
	isPlaying,
	canResync,
	onTogglePlay,
	onResync,
	onClose,
}: PartyDisplayProps) {
	const exitRef = useRef<HTMLButtonElement>(null);
	useScreenWakeLock();
	useEffect(() => {
		exitRef.current?.focus();
	}, []);

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Channel theme display"
			data-testid="channel-party-mode"
			className="channel-party-display no-drag fixed inset-0 z-[100]"
			style={{ backgroundColor: background, color: foreground }}
		>
			<header className="channel-party-header">
				{!isNativeApp() && (
					<div className="channel-party-brand">
						<LogoMark className="h-7 w-7 rounded-lg" />
						<span>DiscoFish</span>
					</div>
				)}
				<div className="channel-party-tools">
					<button
						ref={exitRef}
						type="button"
						onClick={onClose}
						aria-label="Exit theme display"
						title="Exit"
						className="channel-party-icon"
					>
						<MaterialIcon name="close" className="text-2xl" />
					</button>
					{tools}
				</div>
			</header>
			<div className="channel-party-artwork">{artwork}</div>
			<div className="channel-party-copy">
				<p className="text-sm font-semibold">{themeName}</p>
				<h2 className="font-display font-bold" title={channel.name}>
					{channel.name}
				</h2>
				<p role="status" className="text-sm font-semibold">
					{statusText}
				</p>
			</div>
			<div className="channel-party-playback text-sm sm:text-base">
				<button
					type="button"
					onClick={onTogglePlay}
					className="rounded-xl bg-black px-4 font-semibold text-white"
				>
					{isPlaying ? "Pause" : "Play"}
				</button>
				<button
					type="button"
					onClick={onResync}
					disabled={!canResync}
					className="rounded-xl border border-current bg-black/10 px-4 font-semibold disabled:opacity-50"
				>
					Resync audio
				</button>
			</div>
		</div>
	);
}
