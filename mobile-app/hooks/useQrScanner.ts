import { extractPairingCode } from "@discofish/protocol";
import { type BarcodeScanningResult, useCameraPermissions } from "expo-camera";
import { useCallback, useRef, useState } from "react";
import { mobileDiagnostics } from "../lib/diagnostics";

type QrScannerOptions = {
	onPairingCode: (pairingCode: string) => void;
	showError: (message: string | null) => void;
};

export function useQrScanner({ onPairingCode, showError }: QrScannerOptions) {
	const [permission, requestPermission] = useCameraPermissions();
	const [scanning, setScanning] = useState(false);
	// Repeated camera events must not start multiple worklets for one scan.
	const scanLockRef = useRef(false);

	const hasCameraPermission = useCallback(async () => {
		if (permission?.granted) return true;
		const cameraPermission = await requestPermission();
		return cameraPermission.granted;
	}, [permission, requestPermission]);

	const openScanner = useCallback(async () => {
		showError(null);
		if (!(await hasCameraPermission())) {
			mobileDiagnostics.record("mobile.camera-denied");
			showError("Camera access is needed to scan a pairing QR code");
			return;
		}
		scanLockRef.current = false;
		setScanning(true);
	}, [hasCameraPermission, showError]);

	const closeScanner = useCallback(() => setScanning(false), []);

	const onBarcodeScanned = useCallback(
		({ data }: BarcodeScanningResult) => {
			if (scanLockRef.current) return;
			const pairingCode = extractPairingCode(data);
			if (!pairingCode) {
				// Keep the camera open so they can try another code.
				showError("That QR code isn't a DiscoFish pairing code");
				return;
			}
			scanLockRef.current = true;
			setScanning(false);
			onPairingCode(pairingCode);
		},
		[onPairingCode, showError],
	);

	return { scanning, openScanner, closeScanner, onBarcodeScanned };
}
