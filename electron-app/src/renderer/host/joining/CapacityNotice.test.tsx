import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Channel } from "../channels/channel-types";
import { CapacityNotice } from "./CapacityNotice";

const host = {
	channels: [] as Channel[],
	listenerCount: undefined as number | undefined,
};
vi.mock("../channels/use-channels-context", () => ({
	useChannelsState: () => host,
}));
beforeEach(() => {
	host.channels = [];
	host.listenerCount = undefined;
});
const channels = (count: number): Channel[] =>
	Array.from({ length: count }, (_, index) => ({
		id: String(index),
		name: "Music",
		theme: "disco",
		inputs: [{ streamId: "shared", name: "Shared", pid: 1 }],
		listeners: 0,
	}));

it("warns progressively without blocking controls and lets the host collapse and reopen it", () => {
	host.channels = channels(3);
	const view = render(<CapacityNotice />);
	expect(screen.queryByRole("status")).toBeNull();
	host.channels = channels(7);
	view.rerender(<CapacityNotice />);
	expect(screen.getByText("Larger setup")).toBeTruthy();
	expect(screen.getByText(/1 selected inputs/)).toBeTruthy();
	expect(screen.getByText(/You can continue adding/)).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Hide setup warning" }));
	expect(screen.queryByRole("status")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Show setup warning" }));
	expect(screen.getByRole("status")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Hide setup warning" }));
	host.channels = channels(13);
	view.rerender(<CapacityNotice />);
	expect(screen.getByText("Very large setup")).toBeTruthy();
	expect(screen.getByRole("status")).toBeTruthy();
});

it("uses all subscribed listeners, including direct stream listeners, and clears when load falls", () => {
	host.channels = channels(1);
	host.listenerCount = 600;
	const view = render(<CapacityNotice />);
	expect(screen.queryByRole("status")).toBeNull();
	host.listenerCount = 601;
	view.rerender(<CapacityNotice />);
	expect(screen.getByText("Larger setup")).toBeTruthy();
	host.listenerCount = 901;
	view.rerender(<CapacityNotice />);
	expect(screen.getByText("Very large setup")).toBeTruthy();
	host.listenerCount = 600;
	view.rerender(<CapacityNotice />);
	expect(screen.queryByRole("status")).toBeNull();
});

it("warns for many distinct inputs even on a single channel", () => {
	host.channels = channels(1);
	host.channels[0].inputs = Array.from({ length: 37 }, (_, index) => ({
		streamId: String(index),
		name: "Input",
		pid: index,
	}));
	render(<CapacityNotice />);
	expect(screen.getByText("Very large setup")).toBeTruthy();
});
