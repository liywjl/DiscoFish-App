import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ListenerSettingsContext } from "../settings/listener-settings-context";
import { ChannelLook } from "./ChannelLook";

function renderLook(animatedThemes: boolean) {
	const onSelectTheme = vi.fn();
	render(
		<ListenerSettingsContext.Provider
			value={{
				animatedThemes,
				loading: false,
				saving: false,
				error: null,
				reload: vi.fn(),
				changeAnimatedThemes: vi.fn(),
			}}
		>
			<ChannelLook
				channel={{
					id: "main",
					name: "Main floor",
					theme: "disco",
					inputs: [],
					listeners: 0,
				}}
				onSelectTheme={onSelectTheme}
			/>
		</ListenerSettingsContext.Provider>,
	);
	return onSelectTheme;
}

it("offers plain colours while animated themes are off", () => {
	const onSelectTheme = renderLook(false);
	fireEvent.click(
		screen.getByRole("button", { name: "Colour for Main floor: Purple" }),
	);
	expect(screen.getByRole("button", { name: "Purple" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	fireEvent.click(screen.getByRole("button", { name: "Orange" }));
	expect(onSelectTheme).toHaveBeenCalledWith("sardines");
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("offers the illustrated themes once animated themes are on", () => {
	renderLook(true);
	fireEvent.click(
		screen.getByRole("button", { name: "Theme for Main floor: Disco pearl" }),
	);
	expect(
		screen.getByRole("dialog", { name: "Find your frequency." }),
	).toBeInTheDocument();
});
