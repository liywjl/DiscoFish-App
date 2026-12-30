import { Tooltip } from "react-tooltip";
import { useChannelAudioLevels } from "../hooks/useChannelAudioLevels";
import {
	useChannelActions,
	useChannelsState,
} from "../lib/use-channels-context";
import { ChannelCard } from "./ChannelCard";
import { MaterialIcon } from "./MaterialIcon";

const ADD_CHANNEL_BUTTON =
	"flex h-11 items-center justify-center gap-2 bg-transparent border border-secondary text-secondary px-3 text-sm rounded-lg font-bold hover:bg-secondary/10 transition-colors shrink-0";

const EMPTY_CHANNELS_BUTTON =
	"w-full rounded-xl bg-surface-container-high/40 p-8 text-center text-on-surface-variant hover:border-primary/50 transition group border border-dashed border-outline-variant/30";

const NEXT_CHANNEL_BUTTON =
	"channel-host-add flex min-h-[52px] items-center gap-3 p-3 bg-surface-container-high/40 border border-dashed border-outline-variant/30 rounded-2xl group hover:border-primary/50 transition-all w-full text-left";

export function ChannelList() {
	const { channels, availableInputOptions, isLoadingInputs } =
		useChannelsState();
	const { addChannel: onAddChannel } = useChannelActions();
	const levels = useChannelAudioLevels();

	return (
		<div
			id="channel-section"
			data-testid="channel-list"
			className="channel-manager flex flex-col min-h-0 min-w-0 flex-1 p-4 no-drag"
		>
			<div
				className="flex flex-wrap items-center justify-center gap-2 md:gap-4 mb-4 max-w-7xl mx-auto w-full text-on-surface-variant"
				data-testid="how-it-works"
			>
				{[
					{
						icon: "add_circle",
						label: "Create channel",
						color: "text-accent-pink",
					},
					{
						icon: "input",
						label: "Select inputs",
						color: "text-accent-cyan",
					},
					{
						icon: "qr_code_2",
						label: "Share QR",
						color: "text-accent-amber",
					},
					{
						icon: "headphones",
						label: "Listen",
						color: "text-accent-green",
					},
				].map((step, i) => (
					<div key={step.label} className="flex items-center gap-2 md:gap-4">
						{i > 0 && (
							<MaterialIcon
								name="chevron_right"
								className="text-base text-outline-variant"
							/>
						)}
						<div className="flex items-center gap-2">
							<MaterialIcon
								name={step.icon}
								className={`text-base ${step.color}`}
							/>
							<span className="text-xs font-medium tracking-wide">
								{step.label}
							</span>
						</div>
					</div>
				))}
			</div>

			<section className="channel-panel bg-surface-container-low rounded-xl p-4 border border-white/5 max-w-7xl mx-auto w-full flex flex-col min-h-0 flex-1">
				<div className="flex items-center justify-between gap-3 mb-4 shrink-0">
					<div className="relative">
						<div className="flex items-center gap-2 mb-2">
							<MaterialIcon
								name="subscriptions"
								className="text-3xl text-secondary"
							/>
							<h2 className="text-2xl font-bold tracking-tighter text-on-surface font-headline">
								Channels
							</h2>
						</div>
						<p className="text-sm text-on-surface-variant">
							Manage channels and their input sources.
						</p>
					</div>
					<button
						type="button"
						className={ADD_CHANNEL_BUTTON}
						onClick={onAddChannel}
						data-testid="add-channel-button"
						data-tooltip-id="channel-list-tooltip"
						data-tooltip-content="Create a new channel"
					>
						<MaterialIcon name="add" />
						Add Channel
					</button>
				</div>

				<div
					className="channel-scroll space-y-2 min-h-0 overflow-y-auto p-2 -m-2"
					data-testid="channel-scroll"
				>
					{channels.length === 0 ? (
						<button
							type="button"
							onClick={onAddChannel}
							className={EMPTY_CHANNELS_BUTTON}
							data-testid="empty-channels-message"
						>
							No channels yet. Click{" "}
							<span className="text-primary font-semibold uppercase tracking-widest text-xs group-hover:opacity-90">
								Add Channel
							</span>{" "}
							to create one.
						</button>
					) : (
						<>
							{channels.map((ch) => (
								<ChannelCard
									key={ch.id}
									channel={ch}
									availableInputs={availableInputOptions}
									isLoadingInputs={isLoadingInputs}
									levels={levels}
								/>
							))}

							<button
								type="button"
								onClick={onAddChannel}
								className={NEXT_CHANNEL_BUTTON}
							>
								<div className="flex h-8 w-16 shrink-0 items-center justify-center">
									<MaterialIcon
										name="add_circle"
										className="text-2xl text-primary"
									/>
								</div>
								<div className="flex-1 min-w-0 flex items-center gap-3">
									<span className="text-on-surface-variant font-medium text-sm">
										Channel {channels.length + 1}
									</span>
									<span className="text-primary font-bold text-xs uppercase tracking-widest">
										Initialize
									</span>
								</div>
							</button>
						</>
					)}
				</div>
			</section>

			<Tooltip id="channel-list-tooltip" />
			<Tooltip id="channel-tooltip" />
		</div>
	);
}
