import { memo } from "react";
import type { StreamInfo } from "../../../shared/listener-messages";
import { pluralize } from "../../lib/utils";
import { AudioVisualizer } from "../AudioVisualizer";
import { MaterialIcon } from "../MaterialIcon";
import { ToggleChip } from "../ToggleChip";
import {
	LISTEN_OPTION,
	LISTEN_OPTION_DETAIL,
	LISTEN_OPTION_TITLE,
} from "./option-classes";

interface StreamOptionProps {
	stream: StreamInfo;
	selected: boolean;
	playing: boolean;
	getAnalyser: () => AnalyserNode | null;
	onSelect: (streamId: string) => void;
}

export const StreamOption = memo(function StreamOption({
	stream,
	selected,
	playing,
	getAnalyser,
	onSelect,
}: StreamOptionProps) {
	return (
		<ToggleChip
			pressed={selected}
			onClick={() => onSelect(stream.id)}
			className={LISTEN_OPTION}
			data-testid="stream-option"
		>
			<MaterialIcon name="music_note" className="!text-xl shrink-0" />
			<span className="flex min-h-12 min-w-0 flex-1 flex-col justify-center">
				<span className={LISTEN_OPTION_TITLE} title={stream.appName}>
					{stream.appName}
				</span>
				<span className={LISTEN_OPTION_DETAIL}>
					{stream.clientCount} {pluralize(stream.clientCount, "listener")}
				</span>
			</span>
			{selected && (
				<AudioVisualizer
					getAnalyser={getAnalyser}
					isActive={playing}
					className="shrink-0 text-primary"
				/>
			)}
		</ToggleChip>
	);
});
