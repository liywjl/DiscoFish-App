import { useEffect } from "react";
import { useListenerSettings } from "../../lib/listener-settings-context";

export function AnimatedThemesSetting() {
	const {
		animatedThemes,
		loading,
		saving,
		error,
		reload,
		changeAnimatedThemes,
	} = useListenerSettings();

	useEffect(() => {
		void reload();
	}, [reload]);

	return (
		<div className="col-span-12 settings-card">
			<label className="flex items-center justify-between gap-4">
				<span className="font-medium text-on-surface">Animated themes</span>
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
				Swap plain channel colours for moving artwork, for you and your guests.
			</p>
			{error && (
				<p role="alert" className="mt-2 text-xs text-rose-300">
					{error}
				</p>
			)}
		</div>
	);
}
