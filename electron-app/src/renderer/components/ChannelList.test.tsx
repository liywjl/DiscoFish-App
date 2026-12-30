import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Channel } from "../lib/types";
import {
	type ChannelActions,
	ChannelActionsContext,
	type ChannelsState,
	ChannelsStateContext,
} from "../lib/use-channels-context";
import { ChannelList } from "./ChannelList";

vi.mock("../lib/host-api", () => ({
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
				<ChannelList />
			</ChannelsStateContext.Provider>
		</ChannelActionsContext.Provider>,
	);
	expect(screen.getAllByTestId("channel-card")).toHaveLength(3);
	expect(screen.getAllByTestId("tooltip-channel-tooltip")).toHaveLength(1);
});
