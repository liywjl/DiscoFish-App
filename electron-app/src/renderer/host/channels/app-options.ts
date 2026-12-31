import { appStreamId } from "../../../shared/channel-input";
import type { CapturableApp } from "../../../shared/recorder-messages";
import type { AppOption } from "./channel-types";

function isKnownAppName(name: string | undefined): name is string {
	return Boolean(name) && name !== "undefined" && name !== "null";
}

function appLabel(app: CapturableApp): string {
	const name = app.appName?.trim();
	return isKnownAppName(name) ? name : `Unknown app (PID ${app.appPid})`;
}

function sourceLabel(app: CapturableApp): string {
	return `${appLabel(app)} - ${app.title}`;
}

export function toAppOptions(apps: CapturableApp[]): AppOption[] {
	const titled = apps.filter((app) => app.title?.trim());
	const distinct = new Map(titled.map((app) => [app.id, app]));
	const nameCounts = new Map<string, number>();
	for (const app of distinct.values()) {
		const name = sourceLabel(app);
		nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
	}
	return Array.from(distinct.values(), (app) => {
		const name = sourceLabel(app);
		const isNameShared = (nameCounts.get(name) ?? 0) > 1;
		return {
			id: appStreamId(app),
			name,
			icon: app.icon,
			detail: isNameShared ? `PID ${app.appPid} · ID ${app.id}` : undefined,
		};
	}).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
