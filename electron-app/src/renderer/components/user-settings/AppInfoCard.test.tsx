import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppInfoCard } from "./AppInfoCard";

function renderVersion(version: string) {
	render(
		<AppInfoCard
			meta={{ version, lastUpdateCheckAt: null }}
			loading={false}
			onRefresh={vi.fn()}
		/>,
	);
}

it("labels a 0.x version as alpha", () => {
	renderVersion("0.1.0");
	expect(screen.getByText("0.1.0 (alpha)")).toBeInTheDocument();
});

it("shows a stable version as it is", () => {
	renderVersion("1.1.0");
	expect(screen.getByText("1.1.0")).toBeInTheDocument();
});
