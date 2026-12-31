import { type RefObject, useEffect, useRef } from "react";
import {
	type AudioLevels,
	HOST_EVENTS_SOCKET_PATH,
} from "../../../shared/host-events";
import { hostSocketUrl } from "../../server-api/host-api";
import { SILENT_AUDIO_LEVELS } from "./audio-levels";
import {
	type LevelSubscription,
	subscribeToAudioLevels,
} from "./host-level-socket";

export type AudioLevelsRef = RefObject<AudioLevels>;

function followVisibleHostLevels(url: string, levels: AudioLevelsRef) {
	let subscription: LevelSubscription | null = null;
	const showSilence = () => {
		levels.current = SILENT_AUDIO_LEVELS;
	};

	function unsubscribe() {
		subscription?.close();
		subscription = null;
		showSilence();
	}

	function followVisibility() {
		if (document.hidden) {
			unsubscribe();
			return;
		}
		subscription ??= subscribeToAudioLevels({
			url,
			onLevels: (next) => {
				levels.current = next;
			},
			onDisconnect: showSilence,
		});
	}

	followVisibility();
	document.addEventListener("visibilitychange", followVisibility);
	return () => {
		document.removeEventListener("visibilitychange", followVisibility);
		unsubscribe();
	};
}

export function useChannelAudioLevels(): AudioLevelsRef {
	const levels = useRef<AudioLevels>(SILENT_AUDIO_LEVELS);

	useEffect(() => {
		const url = hostSocketUrl(HOST_EVENTS_SOCKET_PATH);
		if (!url) return;
		return followVisibleHostLevels(url, levels);
	}, []);

	return levels;
}
