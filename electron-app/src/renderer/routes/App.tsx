import { lazy, Suspense } from "react";
import Listen from "./Listen";

const HostApp = lazy(() => import("./HostApp"));

function isHostPath(path: string) {
	return path === "/host" || path.startsWith("/host/");
}

export default function App() {
	if (!isHostPath(window.location.pathname)) return <Listen />;
	return (
		<Suspense fallback={<div className="p-6 text-on-surface">Loading…</div>}>
			<HostApp />
		</Suspense>
	);
}
