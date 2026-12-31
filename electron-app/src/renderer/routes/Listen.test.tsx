import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelInfo } from "../../shared/listener-messages";
import Listen from "./Listen";

const { useAudioPlayer, useWebSocketStream } = vi.hoisted(() => ({
	useAudioPlayer: vi.fn(),
	useWebSocketStream: vi.fn(),
}));

vi.mock("../hooks/useAudioPlayer", () => ({ useAudioPlayer }));
vi.mock("../hooks/useWebSocketStream", () => ({ useWebSocketStream }));

const channels: ChannelInfo[] = [
	{
		id: "red",
		name: "Red room",
		color: "#ef4444",
		inputs: [],
		streamIds: [],
		listenerCount: 0,
	},
	{
		id: "green",
		name: "Green room",
		color: "#22c55e",
		inputs: [],
		streamIds: [],
		listenerCount: 0,
	},
];

function listenerState() {
	return {
		status: "connected",
		statusText: "Connected",
		channels,
		streams: [
			{ id: "first", appName: "First input", appPid: 1, clientCount: 0 },
			{ id: "second", appName: "Second input", appPid: 2, clientCount: 0 },
		],
		currentChannelId: null as string | null,
		currentStreamId: null as string | null,
		subscriptionLoss: null as string | null,
		config: { sampleRate: 48000, channels: 2 },
		clockEstimate: null,
		subscribe: vi.fn(),
		subscribeToChannel: vi.fn(),
		subscribeToDebugTone: vi.fn(),
		unsubscribe: vi.fn(),
		setOnAudioData: vi.fn(),
		isSubscribeTarget: vi.fn((_target: { channelId?: string }) => false),
	};
}

function playerState() {
	return {
		isPlaying: false,
		togglePlay: vi.fn(),
		pauseAudio: vi.fn(),
		ensureAudio: vi.fn(),
		processAudioData: vi.fn(),
		resetAudio: vi.fn(),
		resyncAudio: vi.fn(),
		getAnalyser: () => null,
		quality: { quality: "good" },
		sync: {
			state: "paused",
			health: "idle",
			label: "Paused",
			canResync: false,
			isTimelineCalibrated: true,
		},
	};
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe("listener selection", () => {
	it("keeps the first selected nondefault channel while its acknowledgement is pending", () => {
		const socket = listenerState();
		const player = playerState();
		useWebSocketStream.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<Listen />);
		fireEvent.click(screen.getAllByTestId("channel-option")[1]);
		expect(socket.subscribeToChannel.mock.calls).toEqual([["green"]]);
		expect(player.ensureAudio).toHaveBeenCalledTimes(1);
		expect(player.togglePlay).toHaveBeenCalledTimes(1);

		socket.currentChannelId = "green";
		player.isPlaying = true;
		rerender(<Listen />);
		expect(screen.getAllByTestId("channel-option")[1]).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		fireEvent.click(screen.getByTestId("show-channel-colour"));
		expect(
			screen.getByRole("dialog", { name: "Channel theme display" }),
		).toHaveStyle({ backgroundColor: "#22c55e" });
		expect(socket.subscribeToChannel.mock.calls).toEqual([["green"]]);
	});

	it("starts a selected nondefault stream without subscribing to the first stream", () => {
		const socket = { ...listenerState(), channels: [] };
		const player = playerState();
		useWebSocketStream.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<Listen />);
		fireEvent.click(screen.getAllByTestId("stream-option")[1]);
		expect(socket.subscribe.mock.calls).toEqual([["second"]]);
		expect(player.togglePlay).toHaveBeenCalledTimes(1);
		socket.currentStreamId = "second";
		rerender(<Listen />);
		expect(screen.getAllByTestId("stream-option")[1]).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	it("switches channels while playing without pausing", () => {
		const socket = { ...listenerState(), currentChannelId: "red" };
		const player = { ...playerState(), isPlaying: true };
		useWebSocketStream.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		render(<Listen />);
		fireEvent.click(screen.getAllByTestId("channel-option")[1]);
		expect(socket.subscribeToChannel.mock.calls).toEqual([["green"]]);
		expect(player.togglePlay).not.toHaveBeenCalled();
	});

	it("leaves the audio alone when tapping the channel already playing", () => {
		const stream = listenerState();
		stream.currentChannelId = "red";
		stream.isSubscribeTarget.mockImplementation(
			(target: { channelId?: string }) => target.channelId === "red",
		);
		const player = playerState();
		player.isPlaying = true;
		useWebSocketStream.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(player);
		render(<Listen />);
		player.resetAudio.mockClear();

		fireEvent.click(screen.getByRole("button", { name: /Red room/ }));

		expect(player.resetAudio).not.toHaveBeenCalled();
		expect(stream.subscribeToChannel).not.toHaveBeenCalled();
	});

	it("resumes when tapping the selected channel while paused", () => {
		const stream = listenerState();
		stream.currentChannelId = "red";
		stream.isSubscribeTarget.mockImplementation(
			(target: { channelId?: string }) => target.channelId === "red",
		);
		const player = playerState();
		useWebSocketStream.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(player);
		render(<Listen />);

		fireEvent.click(screen.getByRole("button", { name: /Red room/ }));

		expect(player.togglePlay).toHaveBeenCalledOnce();
		expect(stream.subscribeToChannel).not.toHaveBeenCalled();
	});

	it("goes back to the playing channel when tapped before another's switch lands", () => {
		const stream = listenerState();
		stream.currentChannelId = "red";
		stream.isSubscribeTarget.mockImplementation(
			(target: { channelId?: string }) => target.channelId === "green",
		);
		const player = playerState();
		player.isPlaying = true;
		useWebSocketStream.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(player);
		render(<Listen />);

		fireEvent.click(screen.getByRole("button", { name: /Red room/ }));

		expect(stream.subscribeToChannel).toHaveBeenCalledWith("red");
	});

	it("stops playback once when the host removes the playing channel", () => {
		const socket = listenerState();
		socket.currentChannelId = "red";
		const player = { ...playerState(), isPlaying: true };
		useWebSocketStream.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<Listen />);
		expect(player.pauseAudio).not.toHaveBeenCalled();
		player.resetAudio.mockClear();

		socket.currentChannelId = null;
		socket.subscriptionLoss = "channel_removed";
		rerender(<Listen />);
		expect(player.pauseAudio).toHaveBeenCalledOnce();
		expect(player.resetAudio).toHaveBeenCalledOnce();
		expect(screen.getByRole("alert")).toHaveTextContent(
			"The host removed this channel.",
		);
		rerender(<Listen />);
		expect(player.pauseAudio).toHaveBeenCalledOnce();
	});

	it("leaves a listener playing when the media Play action arrives", () => {
		useWebSocketStream.mockReturnValue(listenerState());
		const player = { ...playerState(), isPlaying: true };
		useAudioPlayer.mockReturnValue(player);
		render(<Listen />);

		useAudioPlayer.mock.calls[0][0].onMediaPlay();

		expect(player.togglePlay).not.toHaveBeenCalled();
	});

	it("treats the media Play key like the Play button", () => {
		const stream = listenerState();
		useWebSocketStream.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(playerState());
		render(<Listen />);

		const options = useAudioPlayer.mock.calls[0][0];
		options.onMediaPlay();

		expect(stream.subscribeToChannel).toHaveBeenCalledWith("red");
	});

	it("uses the first channel only when Play has no existing selection", () => {
		const socket = listenerState();
		const player = playerState();
		useWebSocketStream.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<Listen />);
		fireEvent.click(screen.getByTestId("play-pause-button"));
		expect(socket.subscribeToChannel.mock.calls).toEqual([["red"]]);
		expect(player.togglePlay).toHaveBeenCalledTimes(1);

		socket.currentChannelId = "green";
		rerender(<Listen />);
		fireEvent.click(screen.getByTestId("play-pause-button"));
		expect(socket.subscribeToChannel.mock.calls).toEqual([["red"]]);
		expect(player.togglePlay).toHaveBeenCalledTimes(2);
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
