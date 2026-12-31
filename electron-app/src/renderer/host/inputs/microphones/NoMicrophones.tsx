import { MaterialIcon } from "../../../ui/MaterialIcon";

export function NoMicrophones() {
	return (
		<div className="flex min-h-48 flex-col items-center justify-center text-center text-on-surface-variant">
			<MaterialIcon name="mic_off" className="mb-3" />
			<p>No microphones detected</p>
			<p className="mt-2 text-sm">Connect a microphone or audio interface.</p>
		</div>
	);
}
