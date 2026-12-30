import { MaterialIcon } from "./MaterialIcon";

interface RemoveInputBadgeProps {
	name: string;
	onRemove: () => void;
	revealClassName: string;
	testId?: string;
}

const REMOVE_BADGE =
	"absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-white opacity-0 transition-opacity focus-visible:opacity-100";

export function RemoveInputBadge({
	name,
	onRemove,
	revealClassName,
	testId,
}: RemoveInputBadgeProps) {
	return (
		<button
			type="button"
			className={`${REMOVE_BADGE} ${revealClassName}`}
			aria-label={`Remove ${name}`}
			data-testid={testId}
			onClick={(event) => {
				event.stopPropagation();
				onRemove();
			}}
		>
			<MaterialIcon name="close" className="!text-[0.625rem] !leading-none" />
		</button>
	);
}
