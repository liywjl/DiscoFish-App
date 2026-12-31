import { lazy, Suspense } from "react";
import GuestPage from "./guest/GuestPage";

const HostApp = lazy(() => import("./host/HostApp"));

function isHostPath(path: string) {
	return path === "/host" || path.startsWith("/host/");
}

export default function App() {
	if (!isHostPath(window.location.pathname)) return <GuestPage />;
	return (
		<Suspense fallback={<div className="p-6 text-on-surface">Loading…</div>}>
			<HostApp />
		</Suspense>
	);
}
