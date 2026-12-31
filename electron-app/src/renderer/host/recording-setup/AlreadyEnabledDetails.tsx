export function AlreadyEnabledDetails({
	onRestart,
}: {
	onRestart: () => void;
}) {
	return (
		<details className="mt-2 text-xs text-on-surface-variant">
			<summary className="cursor-pointer">Already enabled?</summary>
			<p className="mt-2">Restart DiscoFish to apply the change.</p>
			<button
				type="button"
				className="mt-2 text-primary underline underline-offset-4"
				onClick={onRestart}
			>
				Restart DiscoFish
			</button>
			<p className="mt-1">This pauses any active broadcast.</p>
		</details>
	);
}
