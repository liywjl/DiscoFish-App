import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "react-tooltip/dist/react-tooltip.css";
import AdvancedPage from "./AdvancedPage";
import { HostLayout } from "./HostLayout";
import SimplePage from "./SimplePage";

export default function HostApp() {
	return (
		<BrowserRouter>
			<Routes>
				<Route element={<HostLayout />}>
					<Route path="/host" element={<SimplePage />} />
					<Route path="/host/advanced" element={<AdvancedPage />} />
				</Route>
				<Route path="*" element={<Navigate to="/host" replace />} />
			</Routes>
		</BrowserRouter>
	);
}
