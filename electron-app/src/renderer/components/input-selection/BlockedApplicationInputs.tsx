import { MaterialIcon } from "../MaterialIcon";

export function BlockedApplicationInputs({
	onShowSetup,
}: {
	onShowSetup?: () => void;
}) {
	return (
		<div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
			<MaterialIcon name="lock" className="text-3xl text-on-surface-variant" />
			<p className="text-sm text-on-surface">
				Allow recording access to select application audio.
			</p>
			<button
				type="button"
				className="btn-primary text-sm"
				onClick={onShowSetup}
			>
				Set up application audio
			</button>
		</div>
	);
}
