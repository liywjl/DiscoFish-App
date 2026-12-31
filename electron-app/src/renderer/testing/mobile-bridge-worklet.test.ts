import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useBridgeWorklet } from "../../../../mobile-app/hooks/useBridgeWorklet";

const started = vi.hoisted(() => [] as { terminate: () => void }[]);
vi.mock("react-native-bare-kit", () => ({
	Worklet: class {
		IPC = {};
		terminate = vi.fn();
		start() {
			started.push(this);
		}
	},
}));
vi.mock("bare-rpc", () => ({ default: class {} }));
vi.mock("../../../../mobile-app/worklet/worklet.bundle.mjs", () => ({
	default: "",
}));

describe("mobile bridge worklet", () => {
	it("ends the bridge when the screen that started it goes away", () => {
		const { result, unmount } = renderHook(() =>
			useBridgeWorklet(() => undefined),
		);
		act(() => result.current.connectWith("y".repeat(52)));

		unmount();

		expect(started).toHaveLength(1);
		expect(started[0].terminate).toHaveBeenCalledOnce();
	});
});
