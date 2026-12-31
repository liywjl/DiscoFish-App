import type { InputOption } from "../../channels/channel-types";

export function InputHeading({
	input,
}: {
	input: Pick<InputOption, "name" | "detail">;
}) {
	return (
		<>
			<h3 className="text-sm font-semibold text-on-surface break-words">
				{input.name}
			</h3>
			{input.detail && (
				<p className="mt-1 text-xs text-on-surface-variant break-words">
					{input.detail}
				</p>
			)}
		</>
	);
}
