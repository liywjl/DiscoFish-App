import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyChannelCommand } from "../../server/channels/channel-command";
import { hostFetch } from "../server-api/host-api";
import { ChannelsProvider } from "./channels/channels-context";
import { useChannelsState } from "./channels/use-channels-context";
import { CHANNEL_POLL_MS } from "./channels/useChannels";
import SimplePage from "./SimplePage";

vi.mock("../server-api/host-api", () => ({
	hostFetch: vi.fn(),
	hostSocketUrl: () => null,
}));

type SavedChannels = ReturnType<typeof applyChannelCommand>;

const livingRoom = {
	id: "living-room",
	name: "Living room",
	theme: null,
	color: "#22c55e",
	inputs: [],
	streamIds: [],
	inputDetails: [],
	clients: new Set<never>(),
};

let saved: SavedChannels;

function runChannelCommand(command: unknown) {
	const current = new Map(
		saved.map((channel) => [
			channel.id,
			{ ...channel, clients: new Set<never>() },
		]),
	);
	saved = applyChannelCommand(current, command);
}

function channelSnapshot() {
	return {
		channels: saved.map((channel) => ({ ...channel, listenerCount: 0 })),
	};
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
			runChannelCommand(JSON.parse(String(init?.body)));
		return Response.json({});
	});
});

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

it("keeps only the saved channel when it opens", async () => {
	saved = [livingRoom];

	openSimpleMode();
	await letSetupSettle();

	expect(saved.map((channel) => channel.name)).toEqual(["Living room"]);
});

it("creates one channel on first launch", async () => {
	saved = [];

	openSimpleMode();
	await letSetupSettle();

	expect(saved.map((channel) => channel.name)).toEqual(["Channel 1"]);
});

it("creates a channel when every channel has been removed", async () => {
	saved = [livingRoom];
	openSimpleMode();
	await letSetupSettle();

	saved = [];

	await waitFor(() => expect(saved).toHaveLength(1), {
		timeout: 3 * CHANNEL_POLL_MS,
	});
	await waitFor(() =>
		expect(screen.getByLabelText("Channels")).toHaveTextContent("Channel 1"),
	);
});
