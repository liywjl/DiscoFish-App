import { expect, it } from "vitest";
import {
	describeSubscriptionLoss,
	isSubscriptionLoss,
} from "./subscription-loss";

it("recognises only the codes that end a listener subscription", () => {
	expect(isSubscriptionLoss("channel_removed")).toBe(true);
	expect(isSubscriptionLoss("subscription_unavailable")).toBe(true);
	expect(isSubscriptionLoss("capture_failed")).toBe(false);
	expect(isSubscriptionLoss("toString")).toBe(false);
});

it("explains each loss in listener terms", () => {
	expect(describeSubscriptionLoss("channel_removed")).toMatch(
		/host removed this channel/,
	);
	expect(describeSubscriptionLoss("subscription_unavailable")).toMatch(
		/no longer available/,
	);
});
