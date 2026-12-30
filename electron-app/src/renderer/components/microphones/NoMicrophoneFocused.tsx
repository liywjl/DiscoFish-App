import { MaterialIcon } from "../MaterialIcon";

export function NoMicrophoneFocused() {
	return (
		<div className="py-5 text-center text-on-surface-variant">
			<MaterialIcon name="mic" className="mb-2 text-3xl" />
			<p className="text-sm">Select a microphone to add your voice.</p>
		</div>
	);
}
