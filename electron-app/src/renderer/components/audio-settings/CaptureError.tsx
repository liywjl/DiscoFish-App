import { MaterialIcon } from "../MaterialIcon";

interface CaptureErrorProps {
	message: string;
	onRefreshDevices: () => void;
}

export function CaptureError({ message, onRefreshDevices }: CaptureErrorProps) {
	if (!message) return null;
	return (
		<div role="alert" className="mt-3 break-words text-xs text-rose-300">
			{message}
			<button
				type="button"
				onClick={onRefreshDevices}
				className="mt-2 flex items-center gap-1 text-primary"
			>
				<MaterialIcon name="refresh" className="text-sm" />
				Refresh devices
			</button>
		</div>
	);
}
