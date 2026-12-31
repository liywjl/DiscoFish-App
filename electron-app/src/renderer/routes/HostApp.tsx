import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "react-tooltip/dist/react-tooltip.css";
import { HostLayout } from "./HostLayout";
import Main from "./Main";
import Simple from "./Simple";

export default function HostApp() {
	return (
		<BrowserRouter>
			<Routes>
				<Route element={<HostLayout />}>
					<Route path="/host" element={<Simple />} />
					<Route path="/host/advanced" element={<Main />} />
				</Route>
				<Route path="*" element={<Navigate to="/host" replace />} />
			</Routes>
		</BrowserRouter>
	);
}
