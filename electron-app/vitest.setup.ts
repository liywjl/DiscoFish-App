import "@testing-library/jest-dom/vitest";

import { beforeEach, vi } from "vitest";

function closeOnEscape(this: HTMLDialogElement, event: KeyboardEvent) {
	if (event.key !== "Escape") return;
	const cancel = new Event("cancel", { cancelable: true });
	if (this.dispatchEvent(cancel)) this.close();
}

if (
	typeof HTMLDialogElement !== "undefined" &&
	!HTMLDialogElement.prototype.showModal
) {
	HTMLDialogElement.prototype.show = function show() {
		this.setAttribute("open", "");
	};
	HTMLDialogElement.prototype.showModal = function showModal() {
		this.setAttribute("open", "");
		this.addEventListener("keydown", closeOnEscape);
	};
	HTMLDialogElement.prototype.close = function close() {
		if (!this.hasAttribute("open")) return;
		this.removeAttribute("open");
		this.removeEventListener("keydown", closeOnEscape);
		this.dispatchEvent(new Event("close"));
	};
}

beforeEach(() => {
	if (typeof window === "undefined") return;
	vi.stubGlobal("matchMedia", (query: string) =>
		Object.assign(new EventTarget(), { media: query, matches: false }),
	);
});
