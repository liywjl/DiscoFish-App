export function PipeWireInputNote({ name }: { name: string }) {
	return (
		<div className="min-w-0" data-testid="input-audio-settings">
			<h3 className="text-sm font-semibold break-words">{name}</h3>
			<p className="mt-3 text-xs leading-relaxed text-on-surface-variant">
				PipeWire captures the selected audio stream. An application source
				follows one active stream when playback pauses and resumes. Select
				individual streams or System Audio to capture multiple sources.
			</p>
		</div>
	);
}
