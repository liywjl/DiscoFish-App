import { afterEach, describe, expect, it, vi } from "vitest";
import { bindMediaSession } from "./media-session";

type Handler = (() => void) | null;

function installMediaSession() {
	const handlers = new Map<string, Handler>();
	const mediaSession = {
		metadata: null as unknown,
		setActionHandler: (action: string, handler: Handler) =>
			handlers.set(action, handler),
	};
	vi.stubGlobal(
		"MediaMetadata",
		vi.fn(function MediaMetadataMock(init: MediaMetadataInit) {
			return init;
		}),
	);
	Object.defineProperty(navigator, "mediaSession", {
		configurable: true,
		value: mediaSession,
	});
	return { handlers, mediaSession };
}

afterEach(() => {
	vi.unstubAllGlobals();
	Reflect.deleteProperty(navigator, "mediaSession");
});

describe("bindMediaSession", () => {
	it("routes lock screen play and pause to the player", () => {
		const { handlers, mediaSession } = installMediaSession();
		const actions = { play: vi.fn(), pause: vi.fn() };

		bindMediaSession(actions);
		handlers.get("play")?.();
		handlers.get("pause")?.();

		expect(mediaSession.metadata).toMatchObject({ title: "DiscoFish" });
		expect(actions.play).toHaveBeenCalledOnce();
		expect(actions.pause).toHaveBeenCalledOnce();
	});

	it("clears the session when unbound", () => {
		const { handlers, mediaSession } = installMediaSession();

		const unbind = bindMediaSession({ play: vi.fn(), pause: vi.fn() });
		unbind();

		expect(mediaSession.metadata).toBeNull();
		expect(handlers.get("play")).toBeNull();
		expect(handlers.get("pause")).toBeNull();
	});

	it("does nothing where the Media Session API is missing", () => {
		const unbind = bindMediaSession({ play: vi.fn(), pause: vi.fn() });

		expect(() => unbind()).not.toThrow();
	});
});
