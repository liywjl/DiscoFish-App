export function LoadingApplicationInputs() {
	return (
		<div
			className="flex min-h-48 flex-col items-center justify-center text-center"
			data-testid="loading-inputs"
		>
			<div className="mb-4 h-10 w-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
			<p className="text-lg text-on-surface">Detecting audio sources...</p>
			<p className="mt-2 text-sm text-on-surface-variant">
				Scanning for available applications.
			</p>
		</div>
	);
}
