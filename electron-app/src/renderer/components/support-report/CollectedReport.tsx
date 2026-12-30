import { SUPPORT_ISSUE_URL, type SupportReport } from "@discofish/protocol";

interface CollectedReportProps {
	report: SupportReport;
	text: string;
	busy: boolean;
	onSave: () => void;
}

const BYTES_PER_KIB = 1024;

export function CollectedReport({
	report,
	text,
	busy,
	onSave,
}: CollectedReportProps) {
	return (
		<section className="mt-4" aria-label="Collected report">
			<h3 className="font-semibold">
				Review report · {Math.ceil(text.length / BYTES_PER_KIB)} KiB
			</h3>
			<ul className="my-2 text-sm">
				{report.sources.map((source) => (
					<li key={source.role}>
						{source.role}: {source.availability}{" "}
						{source.snapshot &&
							`· ${source.snapshot.events.length} events · ${source.snapshot.evicted} older events discarded`}
					</li>
				))}
			</ul>
			<details>
				<summary className="cursor-pointer text-sm">View exact JSON</summary>
				<pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-surface-lowest p-3 text-xs">
					{text}
				</pre>
			</details>
			<div className="mt-4 flex flex-wrap gap-3">
				<button
					type="button"
					disabled={busy}
					className="rounded bg-primary px-4 py-2 text-on-primary"
					onClick={onSave}
				>
					Save report
				</button>
				<a
					href={SUPPORT_ISSUE_URL}
					target="_blank"
					rel="noreferrer"
					className="rounded border border-outline-variant px-4 py-2"
				>
					Open GitHub issue
				</a>
			</div>
			<p className="mt-2 text-xs text-on-surface-variant">
				Save the JSON, then attach it to your issue and describe what happened.
				Attachments on public issues are public. No ZIP is needed.
			</p>
		</section>
	);
}
