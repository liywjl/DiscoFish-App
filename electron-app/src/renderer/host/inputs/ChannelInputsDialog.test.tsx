import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppOption } from "../channels/channel-types";
import {
	type ChannelActions,
	ChannelActionsContext,
	ChannelsStateContext,
} from "../channels/use-channels-context";
import {
	PermissionsContext,
	type PermissionsState,
} from "../recording-setup/permissions-context";
import { ChannelInputsDialog } from "./ChannelInputsDialog";

const noop = () => {};

interface DialogSetup {
	apps?: AppOption[];
	selectedIds?: string[];
	isLoadingApps?: boolean;
	addInput?: ChannelActions["addInput"];
	removeInput?: ChannelActions["removeInput"];
}

function renderDialog({
	apps = [],
	selectedIds = [],
	isLoadingApps = false,
	addInput = vi.fn(),
	removeInput = vi.fn(),
}: DialogSetup = {}) {
	const state = { channels: [], appOptions: apps, isLoadingApps };
	const actions = { addInput, removeInput } as unknown as ChannelActions;
	const channel = {
		id: "main",
		name: "Main floor",
		theme: "disco",
		inputs: selectedIds.map((id) => ({ streamId: id, name: id, pid: 1 })),
		listeners: 0,
	};
	render(
		<ChannelActionsContext.Provider value={actions}>
			<ChannelsStateContext.Provider value={state}>
				<ChannelInputsDialog channel={channel} onClose={noop} />
			</ChannelsStateContext.Provider>
		</ChannelActionsContext.Provider>,
	);
}

describe("ChannelInputsDialog", () => {
	it("shows loading state while loading, regardless of the apps", () => {
		renderDialog({ isLoadingApps: true });
		expect(screen.getByTestId("loading-inputs")).toBeInTheDocument();
		// must NOT show the empty-state message while loading — regression guard
		expect(screen.queryByTestId("no-inputs-detected")).toBeNull();
	});

	it("shows 'no inputs detected' when not loading and list is empty", () => {
		renderDialog();
		expect(screen.getByTestId("no-inputs-detected")).toBeInTheDocument();
		expect(screen.queryByTestId("loading-inputs")).toBeNull();
	});

	it("renders an option for each app", () => {
		renderDialog({
			apps: [
				{ id: "app_1", name: "Spotify - Song" },
				{ id: "app_2", name: "Chrome - YouTube" },
			],
		});
		expect(screen.getByText("Spotify - Song")).toBeInTheDocument();
		expect(screen.getByText("Chrome - YouTube")).toBeInTheDocument();
	});

	it("adds an unselected app when it is clicked", () => {
		const addInput = vi.fn();
		renderDialog({ apps: [{ id: "app_1", name: "Spotify" }], addInput });
		screen.getByTestId("input-option").click();
		expect(addInput).toHaveBeenCalledWith("main", "app_1");
	});

	it("removes a selected app when it is clicked", () => {
		const removeInput = vi.fn();
		renderDialog({
			apps: [{ id: "app_1", name: "Spotify" }],
			selectedIds: ["app_1"],
			removeInput,
		});
		screen.getByTestId("input-option").click();
		expect(removeInput).toHaveBeenCalledWith("main", "app_1");
	});
});

it("only marks the selected identity when labels match", () => {
	const addInput = vi.fn();
	const removeInput = vi.fn();
	renderDialog({
		apps: [
			{ id: "app_1", name: "AU Lab - Untitled" },
			{ id: "app_2", name: "AU Lab - Untitled" },
		],
		selectedIds: ["app_1"],
		addInput,
		removeInput,
	});
	const buttons = screen.getAllByTestId("input-option");
	expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
	expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
	buttons[1].click();
	expect(addInput).toHaveBeenCalledWith("main", "app_2");
	buttons[0].click();
	expect(removeInput).toHaveBeenCalledWith("main", "app_1");
});

it("opens recording setup instead of an empty picker when capture is blocked", () => {
	const showSetup = vi.fn();
	const onClose = vi.fn();
	const permissions = {
		blocked: true,
		showSetup,
		status: { supported: false },
	} as unknown as PermissionsState;
	render(
		<PermissionsContext.Provider value={permissions}>
			<ChannelActionsContext.Provider value={{} as ChannelActions}>
				<ChannelInputsDialog
					channel={{
						id: "main",
						name: "Main",
						theme: "disco",
						inputs: [],
						listeners: 0,
					}}
					onClose={onClose}
				/>
			</ChannelActionsContext.Provider>
		</PermissionsContext.Provider>,
	);
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	expect(showSetup).toHaveBeenCalledOnce();
	expect(onClose).toHaveBeenCalledOnce();
});
