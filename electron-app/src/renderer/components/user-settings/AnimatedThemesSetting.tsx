import { useListenerSettings } from "../../hooks/useListenerSettings";

export function AnimatedThemesSetting() {
	const { animatedThemes, loading, saving, error, changeAnimatedThemes } =
		useListenerSettings();

	return (
		<div className="col-span-12 settings-card">
			<label className="flex items-center justify-between gap-4">
				<span className="font-medium text-on-surface">
					Animated listener themes
				</span>
				<input
					type="checkbox"
					role="switch"
					checked={animatedThemes}
					aria-checked={animatedThemes}
					disabled={loading || saving}
					onChange={(event) => void changeAnimatedThemes(event.target.checked)}
					aria-describedby="listener-themes-description"
					className="h-5 w-5 shrink-0 accent-primary"
				/>
			</label>
			<p
				id="listener-themes-description"
				className="mt-2 text-xs text-on-surface-variant"
			>
				Show animated channel backgrounds for all listeners. Off by default.
			</p>
			{error && (
				<p role="alert" className="mt-2 text-xs text-rose-300">
					{error}
				</p>
			)}
		</div>
	);
}
