import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyChannelCommand } from "../../server/channels/channel-command";
import { describeForHost } from "../../server/channels/channel-list";
import type { ChannelState } from "../../server/server-state";
import { hostFetch } from "../server-api/host-api";
import { ChannelsProvider } from "./channels/channels-context";
import { useChannelsState } from "./channels/use-channels-context";
import { CHANNEL_POLL_MS } from "./channels/useChannelSync";
import SimplePage from "./SimplePage";

vi.mock("../server-api/host-api", () => ({
	hostFetch: vi.fn(),
	hostSocketUrl: () => null,
}));

const livingRoom: ChannelState = {
	id: "living-room",
	name: "Living room",
	theme: "jelly",
	inputs: [],
	clients: new Set(),
};

let saved: Map<string, ChannelState>;

function savedChannels(...channels: ChannelState[]) {
	return new Map(channels.map((channel) => [channel.id, { ...channel }]));
}

function savedNames() {
	return Array.from(saved.values(), (channel) => channel.name);
}

function channelSnapshot() {
	return { channels: Array.from(saved.values(), describeForHost) };
}

function ChannelNames() {
	const { channels } = useChannelsState();
	return (
		<output aria-label="Channels">
			{channels.map((channel) => channel.name).join(", ")}
		</output>
	);
}

function openSimpleMode() {
	render(
		<StrictMode>
			<MemoryRouter>
				<ChannelsProvider>
					<SimplePage />
					<ChannelNames />
				</ChannelsProvider>
			</MemoryRouter>
		</StrictMode>,
	);
}

async function letSetupSettle() {
	await screen.findByTestId("advanced-button");
	await new Promise((resolve) => setTimeout(resolve, CHANNEL_POLL_MS + 200));
}

beforeEach(() => {
	vi.mocked(hostFetch).mockImplementation(async (url, init) => {
		if (url === "/api/host/channels") return Response.json(channelSnapshot());
		if (url === "/api/host/channel-command")
			applyChannelCommand(saved, JSON.parse(String(init?.body)));
		return Response.json({});
	});
});

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

it("keeps only the saved channel when it opens", async () => {
	saved = savedChannels(livingRoom);

	openSimpleMode();
	await letSetupSettle();

	expect(savedNames()).toEqual(["Living room"]);
});

it("creates one channel on first launch", async () => {
	saved = savedChannels();

	openSimpleMode();
	await letSetupSettle();

	expect(savedNames()).toEqual(["Channel 1"]);
});

it("creates a channel when every channel has been removed", async () => {
	saved = savedChannels(livingRoom);
	openSimpleMode();
	await letSetupSettle();

	saved = savedChannels();

	await waitFor(() => expect(saved.size).toBe(1), {
		timeout: 3 * CHANNEL_POLL_MS,
	});
	await waitFor(() =>
		expect(screen.getByLabelText("Channels")).toHaveTextContent("Channel 1"),
	);
});
