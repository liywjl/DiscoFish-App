import {
	getChannelAppearance,
	PLAIN_COLOURS,
} from "../../../shared/channel-colours";
import type { Channel } from "../../lib/types";
import { Modal } from "../Modal";
import { ModalHeader } from "../ModalHeader";

interface ChannelColourPickerProps {
	channel: Channel;
	onSelectTheme: (themeId: string) => void;
	onClose: () => void;
}

const PANEL =
	"w-[calc(100%-2rem)] max-w-sm rounded-xl border border-outline-variant/15 bg-surface-low shadow-lg backdrop:bg-black/60";
const COLOUR_OPTION =
	"flex flex-col items-center gap-2 rounded-xl p-3 text-xs text-on-surface-variant transition-colors hover:bg-white/5 aria-pressed:bg-white/10 aria-pressed:text-on-surface";

export function ChannelColourPicker({
	channel,
	onSelectTheme,
	onClose,
}: ChannelColourPickerProps) {
	const { colourName } = getChannelAppearance(channel);

	function choose(themeId: string) {
		onSelectTheme(themeId);
		onClose();
	}

	return (
		<Modal label="Channel colour" onClose={onClose} className={PANEL}>
			<ModalHeader
				className="flex items-center justify-between gap-3 border-b border-white/5 px-5 py-4"
				close={{
					onClose,
					className:
						"text-on-surface-variant hover:text-on-surface p-2 rounded-lg",
					iconClassName: "text-xl",
				}}
			>
				<h2 className="min-w-0 break-words text-lg font-semibold text-on-surface">
					Colour for {channel.name}
				</h2>
			</ModalHeader>
			<div className="grid grid-cols-4 gap-1 p-4">
				{PLAIN_COLOURS.map(({ themeId, name, value }) => (
					<button
						key={themeId}
						type="button"
						aria-pressed={name === colourName}
						onClick={() => choose(themeId)}
						className={COLOUR_OPTION}
					>
						<span
							className="h-10 w-10 rounded-full"
							style={{ backgroundColor: value }}
							aria-hidden="true"
						/>
						{name}
					</button>
				))}
			</div>
		</Modal>
	);
}
