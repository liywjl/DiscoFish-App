import { useState } from "react";
import { assessCapacity } from "../../shared/host-capacity";
import { useChannelsState } from "../lib/use-channels-context";
import { MaterialIcon } from "./MaterialIcon";

export function CapacityNotice() {
	const [dismissedTitle, setDismissedTitle] = useState<string | null>(null);
	const { channels, listenerCount } = useChannelsState();
	const inputs = new Set(
		channels.flatMap((channel) =>
			channel.inputs.map((input) => input.streamId),
		),
	).size;
	const listeners =
		listenerCount ??
		channels.reduce((total, channel) => total + channel.listeners, 0);
	const warning = assessCapacity(channels.length, inputs, listeners);
	if (!warning) return null;
	if (dismissedTitle === warning.title) {
		return (
			<button
				type="button"
				onClick={() => setDismissedTitle(null)}
				aria-label="Show setup warning"
				className="mx-4 my-2 flex shrink-0 self-start items-center gap-2 rounded-full border border-amber-400/30 bg-surface-container-high/60 px-3 py-1.5 text-xs text-amber-300 no-drag"
			>
				<MaterialIcon name="warning" className="text-sm" />
				{warning.title}
			</button>
		);
	}

	return (
		<div
			role="status"
			data-testid="capacity-notice"
			className="mx-4 my-2 flex shrink-0 items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3 text-sm text-amber-200 no-drag"
		>
			<MaterialIcon name="warning" className="mt-0.5 shrink-0" />
			<div className="min-w-0 flex-1">
				<p className="font-semibold">{warning.title}</p>
				<p>{warning.message}</p>
				<p className="mt-1 text-xs text-on-surface-variant">
					{channels.length} channels · {inputs} selected inputs · {listeners}{" "}
					listeners
				</p>
			</div>
			<button
				type="button"
				aria-label="Hide setup warning"
				onClick={() => setDismissedTitle(warning.title)}
				className="shrink-0 rounded p-1 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
			>
				<MaterialIcon name="close" className="text-base" />
			</button>
		</div>
	);
}
