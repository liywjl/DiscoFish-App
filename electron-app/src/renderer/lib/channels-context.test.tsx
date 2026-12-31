import {
	act,
	render,
	renderHook,
	screen,
	waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyChannelCommand } from "../../main/lib/server/channel-command";
import type { ChannelState } from "../../main/lib/server/state-types";
import type { ChannelInput } from "../../shared/channel-input";
import { getChannelTheme } from "../../shared/channel-themes";
import { CHANNEL_POLL_MS } from "../hooks/useChannels";
import { ChannelsProvider } from "./channels-context";
import { hostFetch } from "./host-api";
import {
	type ChannelsState,
	useChannelActions,
	useChannelsContext,
	useChannelsState,
} from "./use-channels-context";

vi.mock("./host-api", () => ({ hostFetch: vi.fn() }));
const request = vi.mocked(hostFetch);
type SavedChannel = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	inputDetails: ChannelInput[];
	listenerCount: number;
};
type FakeHostRequest = {
	channelId: string;
	windowID: number;
	windowTitle: string;
	ownerAppName: string;
	ownerPID: number;
	deviceUID: string;
	firstChannel: number;
	channel: number;
	displayName: string;
	sourceId: string;
	streamId: string;
};
let saved: SavedChannel[];
const windows = [
	{ windowID: 11, ownerPID: 101, ownerAppName: "AU Lab", title: "Untitled" },
	{ windowID: 22, ownerPID: 202, ownerAppName: "AU Lab", title: "Untitled" },
];
const wrapper = ({ children }: { children: React.ReactNode }) => (
	<StrictMode>
		<ChannelsProvider>{children}</ChannelsProvider>
	</StrictMode>
);
const posts = () =>
	request.mock.calls.filter(
		([url, init]) => url === "/api/host/channels" && init?.method === "POST",
	);

function applySavedCommand(body: FakeHostRequest) {
	const current = new Map(
		saved.map((channel) => [
			channel.id,
			{
				...channel,
				inputs: channel.inputDetails.map((input) => input.name),
				streamIds: channel.inputDetails.map((input) => input.streamId),
				clients: new Set(),
			} as ChannelState,
		]),
	);
	saved = applyChannelCommand(current, body).map((channel) => ({
		...channel,
		color: getChannelTheme(channel.theme)?.ink ?? channel.color,
		inputDetails: channel.inputDetails ?? [],
		listenerCount: 0,
	}));
}

function addInput(channel: SavedChannel, input: ChannelInput) {
	channel.inputDetails.push(input);
	return Response.json({ streamId: input.streamId });
}

const inputRoutes: Record<
	string,
	(channel: SavedChannel, body: FakeHostRequest) => Response
> = {
	"/api/host/start-window": (channel, body) => {
		const input = {
			streamId: `window_${body.windowID}`,
			name: `${body.ownerAppName} - ${body.windowTitle}`,
			pid: body.ownerPID,
		};
		channel.inputDetails = channel.inputDetails.filter(
			(item) => item.streamId !== input.streamId,
		);
		return addInput(channel, input);
	},
	"/api/host/start-microphone": (channel, body) => {
		if (body.deviceUID === "denied")
			return Response.json(
				{ error: "Microphone access denied" },
				{ status: 403 },
			);
		return addInput(channel, {
			streamId: `microphone_${body.deviceUID}_${body.channel}`,
			sourceId: `microphone:${body.deviceUID}:${body.channel}`,
			name: body.displayName,
			pid: 0,
			microphone: { deviceUID: body.deviceUID, channel: body.channel },
		});
	},
	"/api/host/start-device": (channel, body) =>
		addInput(channel, {
			streamId: "device_9_3",
			sourceId: body.sourceId,
			name: body.displayName,
			pid: 0,
			deviceCapture: {
				deviceUID: body.deviceUID,
				firstChannel: body.firstChannel,
			},
		}),
	"/api/host/stop": (channel, body) => {
		channel.inputDetails = channel.inputDetails.filter(
			(input) => input.streamId !== body.streamId,
		);
		return Response.json({ ok: true });
	},
};

beforeEach(() => {
	saved = [];
	request.mockReset();
	request.mockImplementation(async (url, init) => {
		if (url === "/api/host/windows")
			return Response.json({ windows, helperConnected: true });
		if (url === "/api/host/channels") return Response.json({ channels: saved });
		const body: FakeHostRequest = JSON.parse(String(init?.body ?? "{}"));
		if (url === "/api/host/channel-command") applySavedCommand(body);
		const channel = saved.find((channel) => channel.id === body.channelId);
		const route = inputRoutes[String(url)];
		if (route && channel) return route(channel, body);
		return Response.json({ ok: true });
	});
});

describe("channel selection and restoration", () => {
	it("adds and restores more than six channels", async () => {
		const host = renderHook(useChannelsContext, { wrapper });
		await waitFor(() => expect(saved).toHaveLength(1));
		await act(() => {
			for (let index = 0; index < 12; index++) host.result.current.addChannel();
		});
		await waitFor(() => expect(saved).toHaveLength(13));
		host.unmount();
		const restored = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(restored.result.current.channels).toHaveLength(13),
		);
	});

	it("starts with an available theme and keeps it after restoration", async () => {
		const first = renderHook(useChannelsContext, { wrapper });
		await waitFor(() => expect(saved).toHaveLength(1));
		const theme = getChannelTheme(saved[0].theme);
		expect(theme).toBeDefined();
		expect(saved[0].color).toBe(theme?.ink);
		await act(() => first.result.current.addChannel());
		await waitFor(() => expect(saved).toHaveLength(2));
		expect(saved[1].theme).not.toBe(theme?.id);
		const selected = saved.map((channel) => channel.theme);
		first.unmount();
		const restored = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(restored.result.current.channels).toHaveLength(2),
		);
		expect(
			restored.result.current.channels.map((channel) => channel.theme),
		).toEqual(selected);
	});

	it("restores a theme without renaming or restarting inputs", async () => {
		const first = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(first.result.current.isLoadingInputs).toBe(false),
		);
		const id = first.result.current.channels[0].id;
		await act(() => first.result.current.addInput(id, "window_22"));
		await act(() => {
			first.result.current.renameChannel(id, "My late night mix");
			first.result.current.setChannelTheme(id, "jelly");
		});
		await waitFor(() =>
			expect(saved[0]).toMatchObject({
				theme: "jelly",
				color: getChannelTheme("jelly")?.ink,
				name: "My late night mix",
			}),
		);
		first.unmount();
		request.mockClear();
		const restored = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(restored.result.current.isLoadingInputs).toBe(false),
		);
		expect(restored.result.current.channels[0]).toMatchObject({
			theme: "jelly",
			name: "My late night mix",
			inputs: [{ streamId: "window_22" }],
		});
		expect(
			request.mock.calls.some(([url]) => url === "/api/host/start-window"),
		).toBe(false);
	});
	it("migrates saved plain colours to available themes without changing channel identity", async () => {
		saved = [
			{
				id: "blue",
				name: "Blue room",
				color: "#3b82f6",
				inputDetails: [],
				listenerCount: 0,
			},
		];
		const { result } = renderHook(useChannelsContext, { wrapper });
		await waitFor(() => expect(result.current.isLoadingInputs).toBe(false));
		expect(result.current.channels[0]).toMatchObject({
			id: "blue",
			name: "Blue room",
		});
		expect(getChannelTheme(result.current.channels[0].theme)).toBeDefined();
		await act(() => result.current.addChannel());
		expect(getChannelTheme(result.current.channels[1].theme)?.ink).toBe(
			result.current.channels[1].color,
		);
		saved[0] = { ...saved[0], theme: null, color: "#22c55e" };
		// The context only reads the saved channels once a poll comes round.
		await waitFor(
			() => expect(result.current.channels[0].color).toBe("#22c55e"),
			{ timeout: 3 * CHANNEL_POLL_MS },
		);
		await act(() =>
			result.current.removeChannel(result.current.channels[1].id),
		);
		await act(() => result.current.addChannel());
		expect(result.current.channels[0].color).toBe("#22c55e");
		expect(getChannelTheme(result.current.channels[1].theme)).toBeDefined();
		await waitFor(() => expect(saved).toHaveLength(2));
	});
	it("adds independent microphone inputs, retains them on refresh, and leaves failed captures out", async () => {
		const { result, unmount } = renderHook(useChannelsContext, { wrapper });
		await waitFor(() => expect(result.current.isLoadingInputs).toBe(false));
		const channelId = result.current.channels[0].id;
		await act(() => result.current.addInput(channelId, "window_11"));
		await act(() =>
			result.current.addMicrophone(channelId, {
				id: 1,
				uid: "one",
				name: "Mic one",
				channelCount: 1,
			}),
		);
		await act(() =>
			result.current.addMicrophone(
				channelId,
				{ id: 2, uid: "two", name: "Mic two", channelCount: 2 },
				2,
			),
		);
		expect(result.current.channels[0].inputs).toHaveLength(3);
		await act(async () => {
			await expect(
				result.current.addMicrophone(channelId, {
					id: 3,
					uid: "denied",
					name: "Denied",
					channelCount: 1,
				}),
			).rejects.toThrow("denied");
		});
		expect(result.current.channels[0].inputs).toHaveLength(3);
		await waitFor(() => expect(saved[0].inputDetails).toHaveLength(3));
		unmount();
		const restored = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(restored.result.current.channels[0]?.inputs).toHaveLength(3),
		);
		expect(restored.result.current.channels[0].inputs[2].microphone).toEqual({
			deviceUID: "two",
			channel: 2,
		});
		await act(() =>
			restored.result.current.removeInput(channelId, "microphone:one:1"),
		);
		expect(
			restored.result.current.channels[0].inputs.map(
				(input) => input.sourceId ?? input.streamId,
			),
		).toEqual(["window_11", "microphone:two:2"]);
	});
	it("selects and removes duplicate labels by source identity", async () => {
		const { result } = renderHook(useChannelsContext, { wrapper });
		await waitFor(() => expect(result.current.isLoadingInputs).toBe(false));
		const channelId = result.current.channels[0].id;
		await act(() => result.current.addInput(channelId, "window_22"));
		expect(result.current.channels[0].inputs[0].pid).toBe(202);
		expect(request).toHaveBeenCalledWith(
			"/api/host/start-window",
			expect.objectContaining({
				body: expect.stringContaining('"windowID":22'),
			}),
		);
		await act(() => result.current.addInput(channelId, "window_11"));
		expect(result.current.channels[0].inputs).toHaveLength(2);
		await act(() => result.current.removeInput(channelId, "window_22"));
		expect(
			result.current.channels[0].inputs.map((input) => input.streamId),
		).toEqual(["window_11"]);
		expect(request).toHaveBeenCalledWith(
			"/api/host/stop",
			expect.objectContaining({
				body: JSON.stringify({ channelId, streamId: "window_22" }),
			}),
		);
	});

	it("restores channel names and exact inputs after a page remount without restarting capture", async () => {
		const first = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(first.result.current.isLoadingInputs).toBe(false),
		);
		const id = first.result.current.channels[0].id;
		await act(() => first.result.current.addInput(id, "window_22"));
		await act(() => {
			first.result.current.renameChannel(id, "Music");
			first.result.current.addChannel();
		});
		await waitFor(() => {
			expect(saved[0].name).toBe("Music");
			expect(saved).toHaveLength(2);
		});
		first.unmount();
		request.mockClear();
		const next = renderHook(useChannelsContext, { wrapper });
		await waitFor(() =>
			expect(next.result.current.isLoadingInputs).toBe(false),
		);
		expect(next.result.current.channels).toHaveLength(2);
		expect(next.result.current.channels[0]).toMatchObject({
			id,
			name: "Music",
			inputs: [{ streamId: "window_22", pid: 202 }],
		});
		expect(
			request.mock.calls.some(
				([url]) => url === "/api/host/start-window" || url === "/api/host/stop",
			),
		).toBe(false);
		expect(
			posts().every(
				([, init]) =>
					JSON.parse(String(init?.body)).channels[0].name === "Music",
			),
		).toBe(true);
	});

	it("does not overwrite the host while restoration is pending or fails", async () => {
		let finish!: (response: Response) => void;
		const pending = new Promise<Response>((resolve) => {
			finish = resolve;
		});
		request.mockImplementation((url) =>
			url === "/api/host/channels"
				? pending
				: Promise.resolve(
						Response.json({ windows: [], helperConnected: true }),
					),
		);
		const view = renderHook(useChannelsContext, { wrapper });
		expect(posts()).toHaveLength(0);

		await act(async () => finish(Response.json({}, { status: 503 })));
		expect(posts()).toHaveLength(0);
		expect(screen.getByRole("alert")).toHaveTextContent(
			"Could not update channels",
		);
		view.unmount();
	});
});

it("replaces a source with a device pair and removes it through the original tile", async () => {
	const { result } = renderHook(useChannelsContext, { wrapper });
	await waitFor(() => expect(result.current.isLoadingInputs).toBe(false));
	const id = result.current.channels[0].id;
	await act(() => result.current.addInput(id, "window_22"));
	await act(() =>
		result.current.setInputDevice(
			id,
			"window_22",
			{ id: 9, uid: "interface", name: "Interface", channelCount: 8 },
			3,
		),
	);
	expect(result.current.channels[0].inputs).toMatchObject([
		{
			streamId: "device_9_3",
			sourceId: "window_22",
			deviceCapture: { deviceUID: "interface", firstChannel: 3 },
		},
	]);
	expect(saved[0].inputDetails).toMatchObject([
		{ streamId: "device_9_3", sourceId: "window_22" },
	]);
	await act(() => result.current.removeInput(id, "window_22"));
	expect(result.current.channels[0].inputs).toHaveLength(0);
	expect(request).toHaveBeenCalledWith(
		"/api/host/stop",
		expect.objectContaining({
			body: JSON.stringify({ channelId: id, streamId: "device_9_3" }),
		}),
	);
});

it("observes agent changes without posting a stale channel list", async () => {
	const view = renderHook(useChannelsContext, { wrapper });
	await waitFor(() => expect(view.result.current.isLoadingInputs).toBe(false));
	saved.push({
		id: "agent",
		name: "Agent channel",
		color: "#22c55e",
		theme: null,
		inputDetails: [],
		listenerCount: 0,
	});
	await waitFor(
		() =>
			expect(
				view.result.current.channels.some((channel) => channel.id === "agent"),
			).toBe(true),
		{ timeout: 2000 },
	);
	await act(() => view.result.current.renameChannel("default", "UI edit"));
	expect(saved.find((channel) => channel.id === "agent")?.name).toBe(
		"Agent channel",
	);
	expect(posts()).toHaveLength(0);
});

it("ignores an older poll that finishes after a user edit", async () => {
	const view = renderHook(useChannelsContext, { wrapper });
	await waitFor(() => expect(view.result.current.isLoadingInputs).toBe(false));
	const original = request.getMockImplementation();
	if (!original) throw new Error("Channel requests are not mocked");
	let finish: ((response: Response) => void) | undefined;
	let hold = true;
	const oldSnapshot = JSON.parse(JSON.stringify({ channels: saved }));
	request.mockImplementation((url, init) => {
		if (url === "/api/host/channels" && hold) {
			hold = false;
			return new Promise<Response>((resolve) => {
				finish = resolve;
			});
		}
		return original(url, init);
	});
	await waitFor(() => expect(finish).toBeDefined(), { timeout: 2000 });
	await act(() => view.result.current.renameChannel("default", "New name"));
	await act(async () => {
		finish?.(Response.json(oldSnapshot));
	});
	expect(view.result.current.channels[0].name).toBe("New name");
	expect(posts()).toHaveLength(0);
});

it("re-renders state consumers only when polled channels change, and never action-only consumers", async () => {
	const renders = { actions: 0, state: 0 };
	let latest: ChannelsState | undefined;
	function ActionsConsumer() {
		useChannelActions();
		renders.actions++;
		return null;
	}
	function StateConsumer() {
		latest = useChannelsState();
		renders.state++;
		return null;
	}
	render(
		<ChannelsProvider>
			<ActionsConsumer />
			<StateConsumer />
		</ChannelsProvider>,
	);
	await waitFor(() => expect(latest?.isLoadingInputs).toBe(false));
	const settled = { ...renders };
	await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
	expect(renders).toEqual(settled);
	saved[0] = { ...saved[0], listenerCount: 5 };
	await waitFor(() => expect(latest?.channels[0].listeners).toBe(5), {
		timeout: 2000,
	});
	expect(renders.state).toBeGreaterThan(settled.state);
	expect(renders.actions).toBe(settled.actions);
});
