import { type ReactNode, useState } from "react";
import { isNativeApp } from "../lib/native-app";
import { MaterialIcon } from "./MaterialIcon";
import { SupportReportDialog } from "./support-report/SupportReportDialog";

interface SupportReportButtonProps {
	className?: string;
	children?: ReactNode;
}

export function SupportReportButton({
	className = "mt-2 shrink-0 py-2 text-xs text-on-surface-variant",
	children,
}: SupportReportButtonProps) {
	const [open, setOpen] = useState(false);
	if (isNativeApp()) return null;
	return (
		<>
			<button
				type="button"
				className={className}
				aria-label="Report a problem"
				title="Report a problem"
				onClick={() => setOpen(true)}
			>
				<span className="inline-flex items-center gap-2">
					<MaterialIcon name="bug_report" className="text-xl" />
					{children}
				</span>
			</button>
			{open && <SupportReportDialog onClose={() => setOpen(false)} />}
		</>
	);
}
