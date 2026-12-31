import type { ChannelInput } from "../../../../shared/channel-input";
import { MaterialIcon } from "../../../ui/MaterialIcon";
import type { AppOption } from "../../channels/channel-types";
import { deviceSourceOf } from "../device-capture";
import { InputAvatar } from "../InputAvatar";
import { SourceCard } from "../SourceCard";

interface AppCardProps {
	app: AppOption;
	input?: ChannelInput;
	focused: boolean;
	onToggle: (appId: string) => void;
	onFocus: (appId: string) => void;
}

function describeApp(app: AppOption, input?: ChannelInput) {
	if (!input) return app.detail ?? "Not selected";
	const capture = deviceSourceOf(input);
	if (capture)
		return `Channels ${capture.firstChannel}–${capture.firstChannel + 1}`;
	return "Application audio";
}

export function AppCard({
	app,
	input,
	focused,
	onToggle,
	onFocus,
}: AppCardProps) {
	return (
		<SourceCard
			selected={Boolean(input)}
			focused={focused}
			settingsButton={
				<button
					type="button"
					aria-label={`Audio settings for ${app.name}`}
					onClick={() => onFocus(app.id)}
					className="absolute bottom-2 right-2 flex h-5 w-5 items-center justify-center rounded-md text-primary hover:bg-primary/10"
				>
					<MaterialIcon name="tune" className="text-base" />
				</button>
			}
		>
			<button
				type="button"
				aria-pressed={Boolean(input)}
				title={app.name}
				data-testid="input-option"
				onClick={() => onToggle(app.id)}
				className="flex w-full min-w-0 flex-col gap-2 rounded-xl p-3 text-left transition-colors hover:bg-surface-container-high"
			>
				<InputAvatar
					name={app.name}
					icon={app.icon}
					alt=""
					className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg bg-surface-container-high"
					imageClassName="h-6 w-6 object-contain"
					fallback={
						<MaterialIcon name="window" className="text-on-surface-variant" />
					}
				/>
				<span className="w-full truncate text-xs font-medium text-on-surface">
					{app.name}
				</span>
				<span className="w-full truncate pr-6 text-[10px] text-on-surface-variant">
					{describeApp(app, input)}
				</span>
			</button>
		</SourceCard>
	);
}
