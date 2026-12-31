import { useId, useState } from "react";
import { getChannelAppearance } from "../../../shared/channel-colours";
import {
	CHANNEL_THEMES,
	families,
	type ThemeFamily,
} from "../../../shared/channel-themes";
import { ChannelArtwork } from "../../themes/ChannelArtwork";
import { InteractiveChannelArtwork } from "../../themes/InteractiveChannelArtwork";
import { useThemeMotion } from "../../themes/useThemeMotion";
import { Modal } from "../../ui/Modal";
import type { Channel } from "./channel-types";

interface ChannelThemePickerProps {
	channel: Channel;
	onSelectTheme: (themeId: string) => void;
	onClose: () => void;
}

export function ChannelThemePicker({
	channel,
	onSelectTheme,
	onClose,
}: ChannelThemePickerProps) {
	const titleId = useId();
	const [themeId, setThemeId] = useState(
		getChannelAppearance(channel).theme.id,
	);
	const [family, setFamily] = useState<ThemeFamily>("All themes");
	const { motionAllowed } = useThemeMotion();
	const appearance = getChannelAppearance({ theme: themeId });
	const visibleThemes = CHANNEL_THEMES.filter(
		(theme) => family === "All themes" || theme.family === family,
	);

	function applyTheme() {
		onSelectTheme(appearance.theme.id);
		onClose();
	}

	return (
		<Modal
			className="channel-theme-picker"
			labelledBy={titleId}
			onClose={onClose}
		>
			<div className="channel-theme-picker-content">
				<header className="channel-theme-picker-header">
					<div>
						<span className="channel-theme-eyebrow">
							DISCOFISH / CHANNEL THEMES
						</span>
						<h2 id={titleId}>Find your frequency.</h2>
						<p>
							A new look for <strong>{channel.name}</strong>. Your channel name
							stays yours.
						</p>
					</div>
					<button
						type="button"
						className="channel-theme-close"
						aria-label="Close theme picker"
						onClick={onClose}
					>
						×
					</button>
				</header>
				<div
					className="channel-theme-preview"
					style={{
						backgroundColor: appearance.background,
						color: appearance.foreground,
					}}
				>
					<div className="channel-theme-preview-art">
						<InteractiveChannelArtwork
							theme={appearance.theme}
							active={motionAllowed}
						/>
					</div>
					<div
						className="channel-theme-preview-copy"
						style={{ backgroundColor: appearance.background }}
					>
						<span className="channel-theme-eyebrow">{appearance.name}</span>
						<h3>{channel.name}</h3>
						<span>Same channel. Different current.</span>
					</div>
				</div>
				<fieldset className="channel-theme-filters">
					<legend className="sr-only">Theme family</legend>
					{families.map((item) => (
						<button
							type="button"
							key={item}
							aria-pressed={family === item}
							onClick={() => setFamily(item)}
						>
							{item}
						</button>
					))}
				</fieldset>
				<div className="channel-theme-grid">
					{visibleThemes.map((theme) => (
						<button
							type="button"
							key={theme.id}
							className="channel-theme-option"
							aria-label={theme.name}
							aria-pressed={themeId === theme.id}
							onClick={() => setThemeId(theme.id)}
						>
							<div className="channel-theme-option-art">
								<ChannelArtwork theme={theme} />
								<span className="channel-theme-check" aria-hidden="true">
									✓
								</span>
							</div>
							<span className="channel-theme-option-name">{theme.name}</span>
							<span className="channel-theme-palette" aria-hidden="true">
								{[theme.background, theme.ink, theme.accent].map((color) => (
									<i key={color} style={{ backgroundColor: color }} />
								))}
							</span>
						</button>
					))}
				</div>
				<footer className="channel-theme-picker-footer">
					<span aria-live="polite">{appearance.name}</span>
					<button
						type="button"
						className="channel-theme-cancel"
						onClick={onClose}
					>
						Cancel
					</button>
					<button
						type="button"
						className="channel-theme-apply"
						onClick={applyTheme}
					>
						Apply theme
					</button>
				</footer>
			</div>
		</Modal>
	);
}
