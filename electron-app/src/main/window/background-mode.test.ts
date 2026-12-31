import { beforeEach, expect, it, vi } from "vitest";
import {
	backgroundWebPreferences,
	backgroundWindowOptions,
} from "./background-mode";

const { hasSwitch } = vi.hoisted(() => ({ hasSwitch: vi.fn() }));
vi.mock("electron", () => ({ app: { commandLine: { hasSwitch } } }));

beforeEach(() => hasSwitch.mockReset());

it("keeps the window hidden when asked to run in the background", () => {
	hasSwitch.mockImplementation((name) => name === "in-background");
	expect(backgroundWindowOptions()).toMatchObject({ show: false });
	expect(backgroundWebPreferences()).toMatchObject({
		disableHtmlFullscreenWindowResize: true,
	});
});

it("leaves the window alone otherwise", () => {
	hasSwitch.mockReturnValue(false);
	expect(backgroundWindowOptions()).toEqual({});
	expect(backgroundWebPreferences()).toEqual({});
});
