import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { HostLayout } from "./HostLayout";
import Listen from "./Listen";

const Main = lazy(() => import("./Main"));
const Simple = lazy(() => import("./Simple"));

export default function App() {
	return (
		<Routes>
			<Route path="/" element={<Listen />} />
			<Route element={<HostLayout />}>
				<Route path="/host" element={<Simple />} />
				<Route path="/host/advanced" element={<Main />} />
			</Route>
			<Route path="*" element={<Navigate to="/" replace />} />
		</Routes>
	);
}
