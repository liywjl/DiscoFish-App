import { MaterialIcon } from "../../../ui/MaterialIcon";

export function NoApplicationInputs() {
	return (
		<div
			className="flex min-h-48 flex-col items-center justify-center text-center"
			data-testid="no-inputs-detected"
		>
			<MaterialIcon name="mic_off" className="mb-3 text-outline" />
			<p className="text-lg text-on-surface">No inputs detected</p>
			<p className="mt-2 text-sm text-on-surface-variant">
				Make sure your audio sources are active and try refreshing.
			</p>
		</div>
	);
}
