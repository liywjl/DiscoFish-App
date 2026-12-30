type StreamMatcher = (streamId: string) => boolean;

type CaptureStopsDeps = {
	isCaptureInUse(streamId: string): boolean;
	sendStop(streamId: string): void;
};

export function createCaptureStops({
	isCaptureInUse,
	sendStop,
}: CaptureStopsDeps) {
	const holds = new Set<{ covers: StreamMatcher }>();
	const postponed = new Set<string>();

	function isHeld(streamId: string): boolean {
		return [...holds].some((hold) => hold.covers(streamId));
	}

	function stopIfUnused(streamId: string) {
		if (isHeld(streamId)) {
			postponed.add(streamId);
			return;
		}
		if (!isCaptureInUse(streamId)) sendStop(streamId);
	}

	function settlePostponed() {
		const streamIds = [...postponed];
		postponed.clear();
		for (const streamId of streamIds) stopIfUnused(streamId);
	}

	function holdDuringStart(covers: StreamMatcher): () => void {
		const hold = { covers };
		holds.add(hold);
		return () => {
			holds.delete(hold);
			settlePostponed();
		};
	}

	return { stopIfUnused, holdDuringStart };
}
