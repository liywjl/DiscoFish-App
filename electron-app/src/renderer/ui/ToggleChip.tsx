import type { ComponentProps } from "react";

export interface ToggleChipProps
	extends Omit<ComponentProps<"button">, "type" | "aria-pressed"> {
	pressed: boolean;
}

export function ToggleChip({ pressed, ...button }: ToggleChipProps) {
	return <button type="button" aria-pressed={pressed} {...button} />;
}
