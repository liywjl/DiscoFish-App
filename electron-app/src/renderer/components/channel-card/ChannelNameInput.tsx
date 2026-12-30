import { useEffect, useState } from "react";
import { normalizeChannelName } from "../../lib/channel-name";

interface ChannelNameInputProps {
	name: string;
	onRename: (name: string) => void;
}

const NAME_INPUT =
	"h-9 w-full rounded-lg border border-outline-variant/20 bg-surface-lowest/60 px-2 py-1.5 text-sm font-semibold text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-primary/35";

export function ChannelNameInput({ name, onRename }: ChannelNameInputProps) {
	const [draft, setDraft] = useState(name);

	useEffect(() => {
		setDraft(name);
	}, [name]);

	function commit() {
		const next = normalizeChannelName(draft);
		setDraft(next);
		if (next !== name) onRename(next);
	}

	return (
		<input
			aria-label="Channel name"
			value={draft}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={commit}
			className={NAME_INPUT}
			data-testid="channel-name-input"
		/>
	);
}
