import type { ReactNode } from "react";
import { MaterialIcon } from "../../ui/MaterialIcon";
import type { MaterialIconName } from "../../ui/material-icons";

const ACCENTS = {
	primary: {
		text: "text-accent-pink",
		bg: "bg-accent-pink/10",
	},
	amber: {
		text: "text-accent-amber",
		bg: "bg-accent-amber/10",
	},
	tertiary: {
		text: "text-accent-green",
		bg: "bg-accent-green/10",
	},
} as const;

interface StepCardProps {
	n: number;
	accent: keyof typeof ACCENTS;
	icon: MaterialIconName;
	title: string;
	children: ReactNode;
	onClick?: () => void;
	"data-testid"?: string;
}

export function StepCard({
	n,
	accent,
	icon,
	title,
	children,
	onClick,
	"data-testid": testId,
}: StepCardProps) {
	const a = ACCENTS[accent];
	const interactive = !!onClick;
	return (
		<div
			data-testid={interactive ? undefined : testId}
			className={`step-card group relative flex flex-col items-center text-left rounded-xl border border-outline-variant/20 hover:border-outline-variant/40 bg-surface-container-high/60 transition-colors ${
				interactive ? "cursor-pointer hover:bg-surface-container-high" : ""
			}`}
		>
			{interactive && (
				<button
					type="button"
					onClick={onClick}
					aria-label={title}
					data-testid={testId}
					className="absolute inset-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
				/>
			)}
			<span
				className={`pointer-events-none relative self-start text-[10px] font-bold uppercase tracking-widest ${a.text}`}
			>
				Step {n}
			</span>
			<div
				className={`step-content relative flex w-full flex-1 flex-col items-center justify-center ${interactive ? "pointer-events-none [&_button]:pointer-events-auto" : ""}`}
			>
				<div
					className={`step-icon flex h-14 w-14 items-center justify-center rounded-xl ${a.bg} ${a.text}`}
				>
					<MaterialIcon name={icon} />
				</div>
				<h3 className="mt-4 text-lg font-bold tracking-tight text-on-surface font-headline text-center">
					{title}
				</h3>
				<div className="step-details mt-3 w-full">{children}</div>
			</div>
		</div>
	);
}
