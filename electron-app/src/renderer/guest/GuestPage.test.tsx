import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelInfo } from "../../shared/listener-messages";
import GuestPage from "./GuestPage";

const { useAudioPlayer, useListenerConnection } = vi.hoisted(() => ({
	useAudioPlayer: vi.fn(),
	useListenerConnection: vi.fn(),
}));

vi.mock("./playback/useAudioPlayer", () => ({ useAudioPlayer }));
vi.mock("./connection/useListenerConnection", () => ({
	useListenerConnection,
}));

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
		chosenChannelId: null as string | null,
		currentChannelId: null as string | null,
		subscriptionLoss: null as string | null,
		config: { sampleRate: 48000, channels: 2 },
		clockEstimate: null,
		joinChannel: vi.fn(),
		playDebugTone: vi.fn(),
		leave: vi.fn(),
		setOnAudioData: vi.fn(),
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
		useListenerConnection.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<GuestPage />);
		fireEvent.click(screen.getAllByTestId("channel-option")[1]);
		expect(socket.joinChannel.mock.calls).toEqual([["green"]]);
		expect(player.ensureAudio).toHaveBeenCalledTimes(1);
		expect(player.togglePlay).toHaveBeenCalledTimes(1);

		socket.chosenChannelId = "green";
		socket.currentChannelId = "green";
		player.isPlaying = true;
		rerender(<GuestPage />);
		expect(screen.getAllByTestId("channel-option")[1]).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		fireEvent.click(screen.getByTestId("show-channel-colour"));
		expect(
			screen.getByRole("dialog", { name: "Channel theme display" }),
		).toHaveStyle({ backgroundColor: "#22c55e" });
		expect(socket.joinChannel.mock.calls).toEqual([["green"]]);
	});

	it("switches channels while playing without pausing", () => {
		const socket = {
			...listenerState(),
			chosenChannelId: "red",
			currentChannelId: "red",
		};
		const player = { ...playerState(), isPlaying: true };
		useListenerConnection.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		render(<GuestPage />);
		fireEvent.click(screen.getAllByTestId("channel-option")[1]);
		expect(socket.joinChannel.mock.calls).toEqual([["green"]]);
		expect(player.togglePlay).not.toHaveBeenCalled();
	});

	it("leaves the audio alone when tapping the channel already playing", () => {
		const stream = listenerState();
		stream.currentChannelId = "red";
		stream.chosenChannelId = "red";
		const player = playerState();
		player.isPlaying = true;
		useListenerConnection.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(player);
		render(<GuestPage />);
		player.resetAudio.mockClear();

		fireEvent.click(screen.getByRole("button", { name: /Red room/ }));

		expect(player.resetAudio).not.toHaveBeenCalled();
		expect(stream.joinChannel).not.toHaveBeenCalled();
	});

	it("resumes when tapping the selected channel while paused", () => {
		const stream = listenerState();
		stream.currentChannelId = "red";
		stream.chosenChannelId = "red";
		const player = playerState();
		useListenerConnection.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(player);
		render(<GuestPage />);

		fireEvent.click(screen.getByRole("button", { name: /Red room/ }));

		expect(player.togglePlay).toHaveBeenCalledOnce();
		expect(stream.joinChannel).not.toHaveBeenCalled();
	});

	it("goes back to the playing channel when tapped before another's switch lands", () => {
		const stream = listenerState();
		stream.currentChannelId = "red";
		stream.chosenChannelId = "green";
		const player = playerState();
		player.isPlaying = true;
		useListenerConnection.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(player);
		render(<GuestPage />);

		fireEvent.click(screen.getByRole("button", { name: /Red room/ }));

		expect(stream.joinChannel).toHaveBeenCalledWith("red");
	});

	it("stops playback once when the host removes the playing channel", () => {
		const socket = listenerState();
		socket.currentChannelId = "red";
		const player = { ...playerState(), isPlaying: true };
		useListenerConnection.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<GuestPage />);
		expect(player.pauseAudio).not.toHaveBeenCalled();
		player.resetAudio.mockClear();

		socket.currentChannelId = null;
		socket.subscriptionLoss = "channel_removed";
		rerender(<GuestPage />);
		expect(player.pauseAudio).toHaveBeenCalledOnce();
		expect(player.resetAudio).toHaveBeenCalledOnce();
		expect(screen.getByRole("alert")).toHaveTextContent(
			"The host removed this channel.",
		);
		rerender(<GuestPage />);
		expect(player.pauseAudio).toHaveBeenCalledOnce();
	});

	it("leaves a listener playing when the media Play action arrives", () => {
		useListenerConnection.mockReturnValue(listenerState());
		const player = { ...playerState(), isPlaying: true };
		useAudioPlayer.mockReturnValue(player);
		render(<GuestPage />);

		useAudioPlayer.mock.calls[0][0].onMediaPlay();

		expect(player.togglePlay).not.toHaveBeenCalled();
	});

	it("treats the media Play key like the Play button", () => {
		const stream = listenerState();
		useListenerConnection.mockReturnValue(stream);
		useAudioPlayer.mockReturnValue(playerState());
		render(<GuestPage />);

		const options = useAudioPlayer.mock.calls[0][0];
		options.onMediaPlay();

		expect(stream.joinChannel).toHaveBeenCalledWith("red");
	});

	it("uses the first channel only when Play has no existing selection", () => {
		const socket = listenerState();
		const player = playerState();
		useListenerConnection.mockReturnValue(socket);
		useAudioPlayer.mockReturnValue(player);
		const { rerender } = render(<GuestPage />);
		fireEvent.click(screen.getByTestId("play-pause-button"));
		expect(socket.joinChannel.mock.calls).toEqual([["red"]]);
		expect(player.togglePlay).toHaveBeenCalledTimes(1);

		socket.chosenChannelId = "green";
		socket.currentChannelId = "green";
		rerender(<GuestPage />);
		fireEvent.click(screen.getByTestId("play-pause-button"));
		expect(socket.joinChannel.mock.calls).toEqual([["red"]]);
		expect(player.togglePlay).toHaveBeenCalledTimes(2);
	});
});

vi.mock("../themes/useThemeMotion", () => ({
	useThemeMotion: () => ({
		motionAllowed: true,
		enabled: true,
		reducedMotion: false,
		setEnabled: vi.fn(),
	}),
}));
