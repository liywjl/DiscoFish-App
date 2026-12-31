import { MaterialIcon } from "../../../ui/MaterialIcon";

export function NoInputFocused() {
	return (
		<div className="py-5 text-center text-on-surface-variant">
			<MaterialIcon name="tune" className="mb-2" />
			<p className="text-sm">Select an input to see its audio options.</p>
		</div>
	);
}
