import { MaterialIcon } from "../MaterialIcon";

const TIPS = [
	{
		icon: "language",
		text: "The app streams over the internet. Browsers use the host’s Wi-Fi.",
	},
	{
		icon: "group",
		text: "Every listener shares the host’s connection. A busy one can drop audio.",
	},
	{
		icon: "router",
		text: "Stuttering? Check your signal and pause large downloads.",
	},
	{
		icon: "refresh",
		text: "Still stuck? Reconnect in the app, or refresh the page.",
	},
];

const TIP_CARD =
	"flex items-center gap-3 rounded-xl border border-outline-variant/30 bg-surface-high/60 p-3";

export function AudioDropTips() {
	return (
		<section className="space-y-3">
			<h3 className="font-display text-base font-semibold text-on-surface">
				Why audio sometimes drops
			</h3>
			<div className="grid gap-2">
				{TIPS.map((tip) => (
					<div key={tip.icon} className={TIP_CARD}>
						<MaterialIcon
							name={tip.icon}
							className="text-xl shrink-0 text-secondary"
						/>
						<p className="text-sm text-on-surface leading-snug">{tip.text}</p>
					</div>
				))}
			</div>
		</section>
	);
}
