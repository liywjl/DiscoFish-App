import type { ReactNode } from "react";

export function ListenPanel({
	intro,
	qr,
	details,
	action,
	testId,
}: {
	intro: ReactNode;
	qr: ReactNode;
	details: ReactNode;
	action: ReactNode;
	testId: string;
}) {
	return (
		<div
			className="grid min-w-0 row-span-4 grid-rows-subgrid"
			data-testid={testId}
		>
			<div className="self-center">{intro}</div>
			<div>{qr}</div>
			<div className="min-w-0 self-center">{details}</div>
			<div>{action}</div>
		</div>
	);
}
