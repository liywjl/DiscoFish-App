import type { ReactNode } from "react";
import { ToggleChip } from "./ToggleChip";

export interface SegmentedOption<Value extends string | number> {
	value: Value;
	label: ReactNode;
	disabled?: boolean;
	testId?: string;
}

interface SegmentedControlProps<Value extends string | number> {
	options: SegmentedOption<Value>[];
	value: Value;
	onChange: (value: Value) => void;
	className: string;
	optionClassName: string;
}

export function SegmentedControl<Value extends string | number>({
	options,
	value,
	onChange,
	className,
	optionClassName,
}: SegmentedControlProps<Value>) {
	return (
		<div className={className}>
			{options.map((option) => (
				<ToggleChip
					key={option.value}
					pressed={option.value === value}
					disabled={option.disabled}
					onClick={() => onChange(option.value)}
					className={optionClassName}
					data-testid={option.testId}
				>
					{option.label}
				</ToggleChip>
			))}
		</div>
	);
}
