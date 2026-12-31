import type { AudioInputDevice } from "../../../../shared/recorder-messages";
import { ToggleChip } from "../../../ui/ToggleChip";
import { stereoPairStarts } from "../device-capture";

interface StereoPairGridProps {
	device: AudioInputDevice;
	pair: number;
	onSelectPair: (firstChannel: number) => void;
}

const PAIR_BUTTON =
	"rounded-lg border px-3 py-2 text-sm border-outline/20 bg-surface-lowest text-on-surface aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary";

export function StereoPairGrid({
	device,
	pair,
	onSelectPair,
}: StereoPairGridProps) {
	const pairs = stereoPairStarts(device.channelCount);
	if (pairs.length === 0)
		return (
			<p className="mt-4 text-xs text-amber-300">
				This device has a single input channel, so it has no stereo pair. Choose
				a device with at least two channels.
			</p>
		);
	return (
		<>
			<div className="mb-2 mt-4 text-xs font-semibold text-on-surface-variant">
				Stereo pair
			</div>
			<fieldset className="grid grid-cols-2 gap-2">
				<legend className="sr-only">Stereo pairs</legend>
				{pairs.map((first) => (
					<ToggleChip
						key={first}
						pressed={pair === first}
						onClick={() => onSelectPair(first)}
						className={PAIR_BUTTON}
					>
						{first}–{first + 1}
					</ToggleChip>
				))}
			</fieldset>
			{pairs.length === 1 && (
				<p className="mt-2 text-xs text-on-surface-variant">
					This device has one stereo pair.
				</p>
			)}
		</>
	);
}
