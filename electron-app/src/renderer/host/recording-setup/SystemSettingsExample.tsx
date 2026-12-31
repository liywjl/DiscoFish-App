import { LogoMark } from "../../ui/LogoMark";

export function SystemSettingsExample({
	settingsTitle,
}: {
	settingsTitle: string;
}) {
	return (
		<figure
			className="rounded-xl bg-[#f2f2f4] p-4 text-[#242428] border border-white/10"
			aria-label={`Example: enable DiscoFish in ${settingsTitle}`}
		>
			<figcaption className="text-[11px] font-medium text-[#68686e] mb-3">
				SYSTEM SETTINGS · EXAMPLE
			</figcaption>
			<p className="text-xs text-[#68686e] mb-1">Privacy &amp; Security</p>
			<p className="text-sm font-semibold mb-4">{settingsTitle}</p>
			<div className="flex items-center gap-3 rounded-lg border border-black/5 bg-white px-3 py-3">
				<LogoMark className="h-9 w-9" />
				<span className="text-sm font-medium flex-1">DiscoFish</span>
				<span
					aria-label="Example toggle switched on"
					role="img"
					className="flex h-6 w-10 justify-end rounded-full bg-[#2878ed] p-[3px]"
				>
					<span className="h-[18px] w-[18px] rounded-full bg-white shadow-sm" />
				</span>
			</div>
			<p className="mt-4 text-xs">Turn on the switch beside DiscoFish.</p>
			<p className="mt-2 text-[11px] text-[#68686e]">
				Not listed? Use + to add DiscoFish from Applications.
			</p>
		</figure>
	);
}
