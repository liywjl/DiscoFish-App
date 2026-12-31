import { useCallback, useEffect, useState } from "react";
import type {
	AutomationAction,
	AutomationSetup,
} from "../../../shared/automation";
import { getHostBridge } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";

const buttonClass =
	"rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm hover:bg-white/15 disabled:opacity-50";
export function AutomationSettings({ onBack }: { onBack: () => void }) {
	const [setup, setSetup] = useState<AutomationSetup>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const [copied, setCopied] = useState<string>();
	const act = useCallback(async (action: AutomationAction) => {
		setBusy(true);
		setError(undefined);
		try {
			const automation = getHostBridge()?.automation;
			if (!automation)
				throw new Error(
					"Open the installed desktop app to set up local automation.",
				);
			setSetup(await automation(action));
		} catch (failure) {
			setError(errorMessage(failure, "Could not update automation settings."));
		} finally {
			setBusy(false);
		}
	}, []);
	useEffect(() => {
		void act("status");
	}, [act]);
	async function copy(value: string, label: string) {
		try {
			await navigator.clipboard.writeText(value);
			setCopied(label);
		} catch {
			setError("Could not copy. Select and copy the text below.");
		}
	}
	return (
		<section
			className="space-y-5 text-on-surface"
			aria-label="Command line & automation"
		>
			<button type="button" className={buttonClass} onClick={onBack}>
				Back to settings
			</button>
			<div>
				<h2 className="text-xl font-semibold">Command line & automation</h2>
				<p className="mt-2 text-sm text-on-surface-variant">
					Control your open DiscoFish session from a terminal or a local AI
					agent. Choose the CLI, MCP, or both.
				</p>
			</div>
			{error && (
				<p
					role="alert"
					className="rounded-xl border border-error/30 bg-error/10 p-3 text-sm"
				>
					{error}
				</p>
			)}
			{setup && (
				<>
					<div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
						<h3 className="font-semibold">1. Allow local access</h3>
						<p className="text-sm text-on-surface-variant">
							Programs running under your computer account can manage channels,
							start audio capture and read sharing links. DiscoFish must stay
							open. System audio permissions still apply.
						</p>
						<button
							type="button"
							className={buttonClass}
							disabled={busy}
							onClick={() => void act(setup.enabled ? "disable" : "enable")}
						>
							{setup.enabled ? "Disable local access" : "Enable local access"}
						</button>
						<span className="ml-3 text-sm" role="status">
							{setup.enabled ? "Enabled" : "Disabled"}
						</span>
					</div>
					<div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
						<h3 className="font-semibold">2. Use the command line</h3>
						<p className="text-sm text-on-surface-variant">
							Install a command for your user account. No Node installation or
							source checkout needed.
						</p>
						<div className="flex flex-wrap gap-2">
							<button
								type="button"
								className={buttonClass}
								disabled={busy}
								onClick={() => void act("install")}
							>
								{setup.installed
									? "Reinstall CLI command"
									: "Install CLI command"}
							</button>
							{setup.installed && (
								<button
									type="button"
									className={buttonClass}
									disabled={busy}
									onClick={() => void act("uninstall")}
								>
									Remove CLI command
								</button>
							)}
						</div>
						<p className="text-xs break-all text-on-surface-variant">
							{setup.launcherPath}
						</p>
						<p className="text-sm text-on-surface-variant">
							{setup.pathHint} Reinstall if you move the app.
						</p>
						<pre className="overflow-x-auto rounded-lg bg-black/25 p-3 text-xs whitespace-pre-wrap break-all">
							{setup.command}
						</pre>
						<button
							type="button"
							className={buttonClass}
							onClick={() => void copy(setup.command, "Command copied")}
						>
							Copy test command
						</button>
					</div>
					<div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
						<h3 className="font-semibold">3. Or connect with MCP</h3>
						<p className="text-sm text-on-surface-variant">
							Add this configuration to a client that supports local stdio MCP
							servers. CLI installation is optional. Your client may use a
							different configuration format.
						</p>
						<pre className="overflow-x-auto rounded-lg bg-black/25 p-3 text-xs whitespace-pre-wrap break-all">
							{setup.mcpConfig}
						</pre>
						<button
							type="button"
							className={buttonClass}
							onClick={() =>
								void copy(setup.mcpConfig, "MCP configuration copied")
							}
						>
							Copy MCP configuration
						</button>
					</div>
					<p className="text-sm text-on-surface-variant">
						Try <code>discofish --help</code> for all commands. Microphone and
						audio-device selection currently require macOS. A hosted chatbot
						needs a local tool connection to reach this app.
					</p>
				</>
			)}
			{copied && (
				<p role="status" className="text-sm">
					{copied}
				</p>
			)}
		</section>
	);
}
