import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChannelInfo } from "../../shared/listener-messages";
import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "../hooks/useAudioPlayer";
import { ListenView } from "./ListenView";

const qrDataUrl = vi.hoisted(() => vi.fn(() => ""));
vi.mock("../hooks/useQrDataUrl", () => ({ useQrDataUrl: qrDataUrl }));

const quality: AudioQualityMetrics = {
	bufferUnderruns: 0,
	totalPacketsReceived: 0,
	averageLatencyMs: 0,
	maxLatencyMs: 0,
	quality: "good",
};

const healthySync: AudioSyncMetrics = {
	state: "playing",
	health: "healthy",
	label: "Playing",
	message: "Audio is synced.",
	canResync: true,
	isAudible: true,
	targetDelaySeconds: 1.5,
	queuedSeconds: 1.5,
	averageJitterMs: 0,
	maxJitterMs: 0,
	recentUnderruns: 0,
	isTimelineCalibrated: true,
	timelineDriftMs: 0,
	lastChunkLatenessMs: 0,
	timelineMisses: 0,
	playbackRate: 1,
	isCorrecting: false,
	scheduleErrorMs: 0,
};

const channel: ChannelInfo = {
	id: "ch_1",
	name: "Main",
	inputs: ["Music"],
	streamIds: ["stream_1"],
	listenerCount: 2,
};

function renderListenView(
	overrides: Partial<ComponentProps<typeof ListenView>> = {},
) {
	const props: ComponentProps<typeof ListenView> = {
		status: "playing",
		statusText: "Playing: Main",
		streams: [],
		channels: [channel],
		currentStreamId: null,
		currentChannelId: "ch_1",
		isPlaying: true,
		quality,
		sync: healthySync,
		getAnalyser: () => null,
		onSelectStream: vi.fn(),
		onSelectChannel: vi.fn(),
		onTogglePlay: vi.fn(),
		onResync: vi.fn(),
		...overrides,
	};

	return {
		...render(<ListenView {...props} />),
		props,
	};
}

describe("ListenView sync status", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("leaves branding to the native app bar in both listener views", () => {
		vi.stubGlobal("ReactNativeWebView", { postMessage: vi.fn() });
		renderListenView();
		expect(screen.queryByText("DiscoFish")).not.toBeInTheDocument();
		fireEvent.click(screen.getByTestId("show-channel-colour"));
		expect(screen.getByTestId("channel-party-mode")).toBeInTheDocument();
		expect(screen.queryByText("DiscoFish")).not.toBeInTheDocument();
	});

	it("keeps branding for standalone browser listeners", () => {
		renderListenView();
		expect(
			screen.getByRole("heading", { name: "DiscoFish" }),
		).toBeInTheDocument();
		fireEvent.click(screen.getByTestId("show-channel-colour"));
		expect(
			within(screen.getByTestId("channel-party-mode")).getByText("DiscoFish"),
		).toBeInTheDocument();
	});

	it("defaults themes off and follows the host without exposing listener settings", () => {
		const { props, rerender } = renderListenView();
		expect(
			screen
				.getByTestId("channel-option")
				.querySelector(".channel-list-artwork"),
		).not.toBeInTheDocument();
		expect(screen.queryByTestId("channel-backdrop")).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Settings" }),
		).not.toBeInTheDocument();
		rerender(<ListenView {...props} animatedThemes />);
		expect(
			screen
				.getByTestId("channel-option")
				.querySelector(".channel-list-artwork"),
		).toBeInTheDocument();
		expect(screen.getByTestId("channel-backdrop")).toBeInTheDocument();
		rerender(<ListenView {...props} animatedThemes={false} />);
		expect(screen.queryByTestId("channel-backdrop")).not.toBeInTheDocument();
		expect(props.onTogglePlay).not.toHaveBeenCalled();
		expect(props.onSelectChannel).not.toHaveBeenCalled();
		expect(screen.getByTestId("channel-listener-count")).toHaveTextContent(
			"2 listeners",
		);
	});

	it("says a channel has no inputs instead of playing over silence", () => {
		renderListenView({ channels: [{ ...channel, inputs: [], streamIds: [] }] });

		expect(screen.getAllByText("No inputs in this channel")[0]).toBeTruthy();
		expect(screen.queryByText("Playing")).toBeNull();
	});

	it("keeps channel rows the artwork's height when themes are off", () => {
		const { props, rerender } = renderListenView();
		const rowDetails = () =>
			within(screen.getByTestId("channel-option")).getByText("Main")
				.parentElement;
		expect(rowDetails()).toHaveClass("min-h-12");
		rerender(<ListenView {...props} animatedThemes />);
		expect(rowDetails()).toHaveClass("min-h-12");
	});

	it("follows the selected channel's live audience without replacing existing creatures", () => {
		const purple = { ...channel, theme: "jelly" };
		const pink = {
			...channel,
			id: "pink",
			theme: "crab",
			listenerCount: 500,
		};
		const { props, rerender } = renderListenView({
			channels: [purple, pink],
			animatedThemes: true,
		});
		const backdrop = screen.getByTestId("channel-backdrop");
		expect(backdrop).toHaveAttribute("data-theme", "jelly");
		expect(backdrop.querySelectorAll("[data-companion]")).toHaveLength(1);
		const firstCompanion = backdrop.querySelector("[data-companion]");
		rerender(
			<ListenView
				{...props}
				channels={[{ ...purple, listenerCount: 500 }, pink]}
			/>,
		);
		expect(backdrop.querySelectorAll("[data-companion]")).toHaveLength(9);
		expect(backdrop.querySelector("[data-companion]")).toBe(firstCompanion);
		expect(screen.getAllByTestId("channel-option")[0]).toHaveTextContent(
			"500 listeners",
		);
		rerender(
			<ListenView {...props} currentChannelId="pink" isPlaying={false} />,
		);
		expect(backdrop).toHaveAttribute("data-theme", "crab");
		expect(backdrop.querySelector(".channel-artwork")).not.toHaveClass(
			"channel-artwork-active",
		);
		rerender(
			<ListenView {...props} channels={[{ ...purple, listenerCount: 0 }]} />,
		);
		expect(backdrop.querySelectorAll("[data-companion]")).toHaveLength(0);
		rerender(<ListenView {...props} channels={[]} />);
		expect(screen.queryByTestId("channel-backdrop")).not.toBeInTheDocument();
	});

	it("shows one theme with persistent resync and exits without toggling playback", () => {
		const blue = { ...channel, theme: "reef" };
		const red = { ...channel, id: "red", name: "Red room", theme: "sardines" };
		const { props, rerender } = renderListenView({
			channels: [blue, red],
			animatedThemes: true,
		});
		screen.getByTestId("show-channel-colour").focus();
		fireEvent.click(screen.getByTestId("show-channel-colour"));
		const display = screen.getByRole("dialog", {
			name: "Channel theme display",
		});
		expect(display).toHaveStyle({ backgroundColor: "#0b1233" });
		expect(within(display).getByRole("status")).toHaveTextContent("Playing");
		expect(
			within(display).queryByRole("button", { name: /Red room/ }),
		).not.toBeInTheDocument();
		expect(within(display).queryByRole("link")).not.toBeInTheDocument();
		fireEvent.click(
			within(display).getByRole("button", { name: "Resync audio" }),
		);
		expect(props.onResync).toHaveBeenCalledOnce();
		expect(props.onSelectChannel).not.toHaveBeenCalled();
		rerender(
			<ListenView {...props} sync={{ ...healthySync, canResync: false }} />,
		);
		expect(
			within(display).getByRole("button", { name: "Resync audio" }),
		).toBeDisabled();
		rerender(<ListenView {...props} currentChannelId="red" />);
		expect(display).toHaveStyle({ backgroundColor: "#160c25" });
		fireEvent.click(
			within(display).getByRole("button", { name: "Exit theme display" }),
		);
		expect(screen.queryByTestId("channel-party-mode")).not.toBeInTheDocument();
		expect(props.onTogglePlay).not.toHaveBeenCalled();
		expect(screen.getByTestId("show-channel-colour")).toHaveFocus();
	});

	it("closes the display if the active channel disappears", () => {
		const { props, rerender } = renderListenView();
		fireEvent.click(screen.getByTestId("show-channel-colour"));
		rerender(<ListenView {...props} channels={[]} />);
		expect(screen.queryByTestId("channel-party-mode")).not.toBeInTheDocument();
	});
	it("keeps the display up while a restarted host restores the channel", () => {
		const { props, rerender } = renderListenView();
		fireEvent.click(screen.getByTestId("show-channel-colour"));

		rerender(<ListenView {...props} status="connecting" channels={[]} />);
		expect(screen.getByTestId("channel-party-mode")).toBeInTheDocument();

		rerender(<ListenView {...props} />);
		expect(screen.getByTestId("channel-party-mode")).toBeInTheDocument();
	});

	it("shows sync status while audio is playing", () => {
		renderListenView();

		expect(screen.getByTestId("status-text")).toHaveTextContent("Playing");
		expect(screen.getByTestId("resync-button")).toBeEnabled();
	});

	it("shows buffering progress while the target buffer is building", () => {
		renderListenView({
			sync: {
				...healthySync,
				state: "buffering",
				health: "buffering",
				label: "Syncing audio",
				message: "Building a short buffer before playback.",
				canResync: false,
				isAudible: false,
				queuedSeconds: 0.8,
			},
		});

		expect(screen.getByTestId("status-text")).toHaveTextContent(
			"Syncing audio",
		);
		expect(screen.getByTestId("sync-status")).toHaveTextContent("0.8s ready");
		expect(screen.getByTestId("resync-button")).toBeDisabled();
	});

	it("calls resync when the resync control is activated", () => {
		const onResync = vi.fn();
		renderListenView({ onResync });

		fireEvent.click(screen.getByTestId("resync-button"));

		expect(onResync).toHaveBeenCalledTimes(1);
	});

	it("prioritizes buffering over calibration and critical jitter", () => {
		renderListenView({
			quality: { ...quality, quality: "critical" },
			sync: {
				...healthySync,
				health: "buffering",
				isTimelineCalibrated: false,
				message: "Building buffer.",
				queuedSeconds: 0.8,
			},
		});

		expect(screen.getByTestId("sync-status")).toHaveTextContent(
			"Building buffer. 0.8s ready",
		);
		expect(screen.getByTestId("sync-status")).toHaveClass("text-sky-300");
	});

	it("keeps calibration text while highlighting critical jitter", () => {
		renderListenView({
			quality: { ...quality, quality: "critical" },
			sync: { ...healthySync, isTimelineCalibrated: false },
		});

		expect(screen.getByTestId("sync-status")).toHaveTextContent(
			"Calibrating shared playback timeline",
		);
		expect(screen.getByTestId("sync-status")).toHaveClass("text-rose-300");
	});

	it("hides playback warnings when paused and uses connection status", () => {
		renderListenView({
			isPlaying: false,
			status: "connected",
			quality: { ...quality, quality: "critical" },
			sync: { ...healthySync, state: "paused", label: "Paused" },
		});

		expect(screen.queryByTestId("sync-status")).not.toBeInTheDocument();
		expect(screen.getByTestId("status-text")).toHaveTextContent("Paused");
		expect(screen.getByTestId("status-indicator")).toHaveClass(
			"bg-emerald-400",
		);
	});

	it("describes critical quality as current connection jitter", () => {
		renderListenView({
			quality: {
				...quality,
				averageLatencyMs: 180,
				maxLatencyMs: 320,
				quality: "critical",
			},
			sync: {
				...healthySync,
				health: "degraded",
				label: "Sync needs attention",
				message: "Audio is playing, but the buffer is running thin.",
			},
		});

		expect(screen.getByTestId("sync-status")).toHaveTextContent(
			"Connection unstable - 180ms avg jitter",
		);
	});

	it("preserves channel selection behavior", () => {
		const onSelectChannel = vi.fn();
		renderListenView({
			currentChannelId: null,
			onSelectChannel,
		});

		fireEvent.click(screen.getByTestId("channel-option"));

		expect(onSelectChannel).toHaveBeenCalledWith("ch_1");
	});

	it("opens diagnostics and triggers server tone when enabled", () => {
		const diagnostics = {
			durationMs: 3000,
			outputMode: "media-stream" as const,
			activeToneLabel: null,
			remainingMs: 0,
			setDurationMs: vi.fn(),
			setOutputMode: vi.fn(),
			playLocalTone: vi.fn(),
			playServerTone: vi.fn(),
			stopTone: vi.fn(),
		};
		renderListenView({ diagnostics });

		fireEvent.click(screen.getByTestId("audio-diagnostics-button"));
		expect(screen.getByTestId("audio-diagnostics-panel")).toBeInTheDocument();

		fireEvent.click(screen.getByTestId("diagnostics-server-440"));
		expect(diagnostics.playServerTone).toHaveBeenCalledWith(440, 3000);
	});

	it("hides the diagnostics entry point without diagnostics controls", () => {
		renderListenView();

		expect(
			screen.queryByTestId("audio-diagnostics-button"),
		).not.toBeInTheDocument();
	});
});

vi.mock("../hooks/useThemeMotion", () => ({
	useThemeMotion: () => ({
		motionAllowed: true,
		enabled: true,
		reducedMotion: false,
		setEnabled: vi.fn(),
	}),
}));

describe("ListenView stream options", () => {
	it("uses a Material symbol instead of an emoji the iOS WebView cannot draw", () => {
		renderListenView({
			channels: [],
			streams: [{ id: "s1", appName: "Spotify", appPid: 1, clientCount: 1 }],
		});
		const option = screen.getByTestId("stream-option");
		expect(option).not.toHaveTextContent("🎵");
		expect(option).toHaveTextContent("music_note");
		expect(option).toHaveTextContent("1 listener");
		expect(option.querySelector("div")).toBeNull();
	});
});

describe("ListenView dialogs", () => {
	it("only builds the share QR once the info dialog is open", () => {
		qrDataUrl.mockClear();
		renderListenView();
		expect(qrDataUrl).not.toHaveBeenCalled();
		fireEvent.click(screen.getByTestId("info-button"));
		expect(screen.getByTestId("info-modal")).toBeInTheDocument();
		expect(qrDataUrl).toHaveBeenCalled();
		fireEvent.click(screen.getByTestId("close-info-modal-button"));
		expect(screen.queryByTestId("info-modal")).not.toBeInTheDocument();
	});
});

describe("ListenView subscription loss", () => {
	it("explains a removed channel while keeping the channel list", () => {
		renderListenView({
			currentChannelId: null,
			isPlaying: false,
			subscriptionLoss: "channel_removed",
		});
		expect(screen.getByRole("alert")).toHaveTextContent(
			"The host removed this channel.",
		);
		expect(screen.getByTestId("channels-list")).toBeInTheDocument();
	});

	it("explains an unavailable channel", () => {
		renderListenView({
			currentChannelId: null,
			isPlaying: false,
			subscriptionLoss: "subscription_unavailable",
		});
		expect(screen.getByRole("alert")).toHaveTextContent(
			"That channel is no longer available.",
		);
	});

	it("shows no notice while the subscription is healthy", () => {
		renderListenView();
		expect(
			screen.queryByTestId("subscription-loss-notice"),
		).not.toBeInTheDocument();
	});
});
