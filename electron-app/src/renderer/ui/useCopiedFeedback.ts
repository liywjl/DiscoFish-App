import { useEffect, useState } from "react";

const COPIED_FEEDBACK_MS = 1200;

export function useCopiedFeedback() {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
		return () => clearTimeout(timer);
	}, [copied]);
	return [copied, setCopied] as const;
}
