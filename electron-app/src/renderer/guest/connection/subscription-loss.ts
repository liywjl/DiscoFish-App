const SUBSCRIPTION_LOSS_MESSAGES = {
	channel_removed:
		"The host removed this channel. Pick another one to keep listening.",
	subscription_unavailable:
		"That channel is no longer available. Pick another one from the list.",
} as const;

export type SubscriptionLoss = keyof typeof SUBSCRIPTION_LOSS_MESSAGES;

export function isSubscriptionLoss(code: string): code is SubscriptionLoss {
	return Object.hasOwn(SUBSCRIPTION_LOSS_MESSAGES, code);
}

export function describeSubscriptionLoss(loss: SubscriptionLoss): string {
	return SUBSCRIPTION_LOSS_MESSAGES[loss];
}
