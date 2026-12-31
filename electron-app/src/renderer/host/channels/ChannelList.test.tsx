import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ListenerSettingsContext } from "../settings/listener-settings-context";
import { ChannelList } from "./ChannelList";
import type { Channel } from "./channel-types";
import {
	type ChannelActions,
	ChannelActionsContext,
	type ChannelsState,
	ChannelsStateContext,
} from "./use-channels-context";

vi.mock("../../server-api/host-api", () => ({
	hostSocketUrl: () => null,
}));
vi.mock("react-tooltip", () => ({
	Tooltip: ({ id }: { id: string }) => <div data-testid={`tooltip-${id}`} />,
}));

const channel = (id: string): Channel => ({
	id,
	name: `Channel ${id}`,
	theme: "jelly",
	inputs: [],
	listeners: 0,
});

it("renders one shared tooltip for every channel card", () => {
	const state: ChannelsState = {
		channels: [channel("a"), channel("b"), channel("c")],
		availableInputOptions: [],
		isLoadingInputs: false,
	};
	const actions = new Proxy({}, { get: () => vi.fn() }) as ChannelActions;
	render(
		<ChannelActionsContext.Provider value={actions}>
			<ChannelsStateContext.Provider value={state}>
				<ListenerSettingsContext.Provider
					value={{
						animatedThemes: false,
						loading: false,
						saving: false,
						error: null,
						reload: vi.fn(),
						changeAnimatedThemes: vi.fn(),
					}}
				>
					<ChannelList />
				</ListenerSettingsContext.Provider>
			</ChannelsStateContext.Provider>
		</ChannelActionsContext.Provider>,
	);
	expect(screen.getAllByTestId("channel-card")).toHaveLength(3);
	expect(screen.getAllByTestId("tooltip-channel-tooltip")).toHaveLength(1);
});
