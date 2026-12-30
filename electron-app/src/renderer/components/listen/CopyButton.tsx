import { useCopiedFeedback } from "../../hooks/useCopiedFeedback";

export function CopyButton({
	value,
	label,
	testId,
	disabled,
	compact = false,
}: {
	value: string;
	label: string;
	testId: string;
	disabled?: boolean;
	compact?: boolean;
}) {
	const [copied, setCopied] = useCopiedFeedback();
	return (
		<button
			type="button"
			className={`btn-primary w-full text-xs disabled:opacity-50 ${compact ? "!px-2" : ""}`}
			disabled={disabled || !value}
			data-testid={testId}
			onClick={async () => {
				if (!value) return;
				try {
					await navigator.clipboard.writeText(value);
					setCopied(true);
				} catch {
					setCopied(false);
				}
			}}
		>
			{copied ? "Copied!" : label}
		</button>
	);
}
