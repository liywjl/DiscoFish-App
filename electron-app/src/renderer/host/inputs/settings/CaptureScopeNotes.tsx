interface CaptureScopeNotesProps {
	deviceMode: boolean;
	selected: boolean;
}

export function CaptureScopeNotes({
	deviceMode,
	selected,
}: CaptureScopeNotesProps) {
	return (
		<>
			{!deviceMode && (
				<p className="mt-3 text-xs leading-relaxed text-on-surface-variant">
					Selecting a window on macOS captures audio from its application. Other
					windows in the same application may share this audio.
				</p>
			)}
			{!selected && (
				<p className="mt-3 text-xs text-on-surface-variant">
					Select this input to change its audio settings.
				</p>
			)}
		</>
	);
}
