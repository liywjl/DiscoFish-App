import { ListenTabs } from "./listen/ListenTabs";
import { MaterialIcon } from "./MaterialIcon";
import { UpdateButton } from "./UpdateButton";

export function Sidebar() {
	return (
		<aside className="host-sidebar hidden md:flex h-full w-60 shrink-0 bg-surface-container-low flex-col p-3 border-r border-white/5 no-drag min-h-0">
			<section className="bg-surface-container-high rounded-xl p-4 border border-white/5">
				<h3 className="text-secondary text-[10px] font-bold uppercase tracking-widest mb-2.5">
					Listen on your phone
				</h3>
				<ListenTabs tabs={["browser", "app"]} showQrDisplay />
			</section>

			<div className="mt-auto pt-4">
				<UpdateButton />
				<section className="support-card mt-2 bg-surface-container-low rounded-xl p-3 border border-outline-variant/20">
					<h3 className="text-secondary text-[10px] font-bold uppercase tracking-widest mb-2">
						Support My Work
					</h3>
					<p className="support-caption text-on-surface-variant text-[11px] leading-relaxed mb-3">
						Keep the disco silent and the party loud.
					</p>
					<a
						href="https://buymeacoffee.com/willlacf"
						target="_blank"
						rel="noreferrer"
						className="flex items-center gap-1 text-secondary text-[11px] font-semibold hover:underline"
					>
						Buy me a coffee{" "}
						<MaterialIcon name="arrow_forward" className="text-[12px]" />
					</a>
				</section>
			</div>
		</aside>
	);
}
