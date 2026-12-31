import type { ConnectionStatus } from "../connection/listener-connection";
import type { ConnectionQuality } from "../playback/playback-health";

type ConnectionLevel = "ok" | "warn" | "alert" | "idle";

interface ConnectionState {
	level: ConnectionLevel;
	label: string;
	message: string;
}

interface ConnectionPillProps {
	status: ConnectionStatus;
	isPlaying: boolean;
	connectionQuality: ConnectionQuality;
}

const LEVEL_STYLES: Record<
	ConnectionLevel,
	{ dot: string; text: string; panel: string }
> = {
	ok: {
		dot: "bg-emerald-400",
		text: "text-emerald-300",
		panel: "border-emerald-400/30 bg-emerald-500/10",
	},
	warn: {
		dot: "bg-amber-400 animate-pulse",
		text: "text-amber-300",
		panel: "border-amber-400/30 bg-amber-500/10",
	},
	alert: {
		dot: "bg-rose-400 animate-pulse",
		text: "text-rose-300",
		panel: "border-rose-400/35 bg-rose-500/10",
	},
	idle: {
		dot: "bg-on-surface-variant/60",
		text: "text-on-surface",
		panel: "border-outline-variant/25 bg-surface-high/50",
	},
};

function assessConnection({
	status,
	isPlaying,
	connectionQuality,
}: ConnectionPillProps): ConnectionState {
	if (status === "connecting")
		return {
			level: "idle",
			label: "Connecting",
			message: "Connecting to the host…",
		};
	if (!isPlaying)
		return {
			level: "idle",
			label: "Ready",
			message: "Tap play to start listening.",
		};
	if (connectionQuality === "critical")
		return {
			level: "alert",
			label: "Poor connection",
			message:
				"Audio may stutter. Check your connection and ask the host to check theirs.",
		};
	if (connectionQuality === "warning")
		return {
			level: "warn",
			label: "Some latency",
			message: "Audio is playing, but the connection has some latency.",
		};
	return {
		level: "ok",
		label: "Connected",
		message: "You're streaming cleanly.",
	};
}

export function ConnectionPill(props: ConnectionPillProps) {
	const connection = assessConnection(props);
	const style = LEVEL_STYLES[connection.level];
	return (
		<section
			className={`rounded-2xl border ${style.panel} px-4 py-3 flex items-center gap-3`}
			data-testid="connection-pill"
		>
			<span
				className={`h-2.5 w-2.5 rounded-full ${style.dot}`}
				aria-hidden="true"
			/>
			<div className="min-w-0">
				<div className={`text-sm font-semibold ${style.text}`}>
					{connection.label}
				</div>
				<div className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
					{connection.message}
				</div>
			</div>
		</section>
	);
}
