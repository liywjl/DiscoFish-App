import type { AudioInputDevice } from "../../../../shared/recorder-messages";
import { StereoPairGrid } from "./StereoPairGrid";

interface DevicePairPickerProps {
	inputId: string;
	devices: AudioInputDevice[];
	deviceUID: string;
	pair: number;
	loading: boolean;
	failed: boolean;
	onSelectDevice: (deviceUID: string) => void;
	onSelectPair: (firstChannel: number) => void;
}

const DEVICE_SELECT =
	"w-full min-w-0 rounded-lg border border-outline/20 bg-surface-lowest p-2 text-sm text-on-surface";

export function DevicePairPicker({
	inputId,
	devices,
	deviceUID,
	pair,
	loading,
	failed,
	onSelectDevice,
	onSelectPair,
}: DevicePairPickerProps) {
	if (loading)
		return (
			<p role="status" className="text-xs text-on-surface-variant">
				Detecting audio input devices…
			</p>
		);
	const device = devices.find((candidate) => candidate.uid === deviceUID);
	const savedDeviceMissing = Boolean(deviceUID) && !device;
	return (
		<>
			<label
				htmlFor={`device-${inputId}`}
				className="mb-2 block text-xs font-semibold text-on-surface-variant"
			>
				Audio input device
			</label>
			<select
				id={`device-${inputId}`}
				value={deviceUID}
				onChange={(event) => onSelectDevice(event.target.value)}
				className={DEVICE_SELECT}
				data-testid="audio-device-select"
			>
				<option value="">Select a device</option>
				{devices.map((candidate) => (
					<option key={candidate.uid} value={candidate.uid}>
						{candidate.name} · {candidate.channelCount} channels
					</option>
				))}
			</select>
			{devices.length === 0 && !failed && (
				<p className="mt-2 text-xs text-on-surface-variant">
					No stereo input devices found. Connect an audio interface or configure
					a virtual audio device.
				</p>
			)}
			{savedDeviceMissing && (
				<p className="mt-2 text-xs text-amber-300">
					The saved device is unavailable. Choose another device.
				</p>
			)}
			{device && (
				<StereoPairGrid
					device={device}
					pair={pair}
					onSelectPair={onSelectPair}
				/>
			)}
		</>
	);
}
