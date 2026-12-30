import { MaterialIcon } from "../MaterialIcon";
import { CopyButton } from "./CopyButton";

export function ShareActions({
	value,
	label,
	testId,
	onShowDisplay,
}: {
	value: string;
	label: string;
	testId: string;
	onShowDisplay?: () => void;
}) {
	if (!onShowDisplay)
		return <CopyButton value={value} label={label} testId={testId} />;

	return (
		<div className="flex gap-1.5">
			<div className="min-w-0 flex-1">
				<CopyButton value={value} label="Copy link" testId={testId} compact />
			</div>
			<button
				type="button"
				className="flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-primary/50 bg-primary/10 px-2 text-[11px] font-semibold text-primary hover:bg-primary/20"
				aria-haspopup="dialog"
				onClick={onShowDisplay}
				data-testid="share-qr-display"
			>
				<MaterialIcon name="tv" className="text-sm" />
				QR display
			</button>
		</div>
	);
}
