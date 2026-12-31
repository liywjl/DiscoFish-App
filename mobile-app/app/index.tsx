import { useCallback, useState } from "react";
import { ListeningScreen } from "../components/listening/ListeningScreen";
import { PairingForm } from "../components/pairing/PairingForm";
import { ScannerScreen } from "../components/scanner/ScannerScreen";
import { SupportReportButton } from "../components/support/SupportReportButton";
import { useAppStateDiagnostics } from "../hooks/useAppStateDiagnostics";
import { useBridgeWorklet } from "../hooks/useBridgeWorklet";
import { useListenerReport } from "../hooks/useListenerReport";
import { usePairingDeepLink } from "../hooks/usePairingDeepLink";
import { useQrScanner } from "../hooks/useQrScanner";

export default function App() {
	const { webview, receive, collect } = useListenerReport();
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const {
		connection,
		connectWith,
		disconnect,
		failConnection,
		isWorkletRunning,
	} = useBridgeWorklet(setError);

	const pairWith = useCallback(
		(pairingCode: string) => {
			setCode(pairingCode);
			connectWith(pairingCode);
		},
		[connectWith],
	);

	const { scanning, openScanner, closeScanner, onBarcodeScanned } =
		useQrScanner({ onPairingCode: pairWith, showError: setError });

	const pairFromLink = useCallback(
		(pairingCode: string) => {
			if (isWorkletRunning()) return;
			closeScanner();
			pairWith(pairingCode);
		},
		[closeScanner, isWorkletRunning, pairWith],
	);

	usePairingDeepLink(pairFromLink);
	useAppStateDiagnostics();

	const connectTypedCode = useCallback(() => {
		if (code.trim()) connectWith(code);
	}, [code, connectWith]);

	const supportReport = <SupportReportButton collectListener={collect} />;

	if (connection.name === "listening") {
		return (
			<ListeningScreen
				supportReport={supportReport}
				port={connection.port}
				pairingCode={connection.pairingCode}
				webview={webview}
				onReportMessage={receive}
				onConnectionFailed={failConnection}
				onDisconnect={disconnect}
			/>
		);
	}

	if (scanning) {
		return (
			<ScannerScreen
				supportReport={supportReport}
				error={error}
				onBarcodeScanned={onBarcodeScanned}
				onCancel={closeScanner}
			/>
		);
	}

	return (
		<PairingForm
			supportReport={supportReport}
			error={error}
			code={code}
			connecting={connection.name === "connecting"}
			onChangeCode={setCode}
			onScan={openScanner}
			onConnect={connectTypedCode}
			onCancel={disconnect}
		/>
	);
}
