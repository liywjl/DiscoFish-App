interface CaptureScopeOptionProps {
	name: string;
	checked: boolean;
	onSelect: () => void;
	title: string;
	description: string;
}

const SCOPE_OPTION =
	"flex cursor-pointer items-start gap-2 rounded-lg border p-3 border-outline/20 bg-surface-lowest has-[:checked]:border-primary has-[:checked]:bg-primary/10";

export function CaptureScopeOption({
	name,
	checked,
	onSelect,
	title,
	description,
}: CaptureScopeOptionProps) {
	return (
		<label className={SCOPE_OPTION}>
			<input
				type="radio"
				name={name}
				checked={checked}
				onChange={onSelect}
				className="mt-1 accent-primary"
			/>
			<span className="text-sm text-on-surface">
				{title}
				<span className="mt-1 block text-xs text-on-surface-variant">
					{description}
				</span>
			</span>
		</label>
	);
}
