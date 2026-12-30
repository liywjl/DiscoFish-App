export interface MediaSessionActions {
	play: () => void;
	pause: () => void;
}

export function bindMediaSession(actions: MediaSessionActions): () => void {
	if (!("mediaSession" in navigator)) return () => undefined;
	const { mediaSession } = navigator;
	mediaSession.metadata = new MediaMetadata({
		title: "DiscoFish",
		artist: "Audio Stream",
		album: "Live Audio",
	});
	mediaSession.setActionHandler("play", actions.play);
	mediaSession.setActionHandler("pause", actions.pause);

	return () => {
		mediaSession.metadata = null;
		mediaSession.setActionHandler("play", null);
		mediaSession.setActionHandler("pause", null);
	};
}
