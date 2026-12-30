import {
	describeSubscriptionLoss,
	type SubscriptionLoss,
} from "../../lib/subscription-loss";
import { MaterialIcon } from "../MaterialIcon";

export function SubscriptionLossNotice({
	loss,
}: {
	loss: SubscriptionLoss | null;
}) {
	if (!loss) return null;
	return (
		<div
			className="mt-2 flex shrink-0 items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300"
			role="alert"
			data-testid="subscription-loss-notice"
		>
			<MaterialIcon name="info" className="text-xl" />
			<span>{describeSubscriptionLoss(loss)}</span>
		</div>
	);
}
