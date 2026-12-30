import { useState } from "react";
import { useAudioInputDevices } from "../../hooks/useAudioInputDevices";
import { hasCaptureChange } from "../../lib/device-capture";
import { errorMessage } from "../../lib/read-error";
import { MaterialIcon } from "../MaterialIcon";
import { CaptureScopeOption } from "./CaptureScopeOption";
import { DevicePairPicker } from "./DevicePairPicker";
import type { InputAudioSettingsProps } from "./types";

export function DeviceCaptureSettings({
	input,
	selected,
	detail,
	onSetInputDevice,
}: InputAudioSettingsProps) {
	const applied = detail?.deviceCapture;
	const [deviceMode, setDeviceMode] = useState(Boolean(applied));
	const [deviceUID, setDeviceUID] = useState(applied?.deviceUID ?? "");
	const [pair, setPair] = useState(applied?.firstChannel ?? 1);
	const [busy, setBusy] = useState(false);
	const [applyError, setApplyError] = useState("");
	const audioDevices = useAudioInputDevices(deviceMode);
	const device = audioDevices.devices.find(
		(candidate) => candidate.uid === deviceUID,
	);
	const changed = hasCaptureChange(applied, { deviceMode, device, pair });
	const error = applyError || audioDevices.error;
	const scopeName = `capture-${input.id}`;

	async function apply() {
		const target = deviceMode ? device : null;
		if (!onSetInputDevice || !selected || !changed || target === undefined)
			return;
		setBusy(true);
		setApplyError("");
		try {
			await onSetInputDevice(input.id, target, pair);
		} catch (failure) {
			setApplyError(errorMessage(failure, "Could not change audio capture"));
		} finally {
			setBusy(false);
		}
	}

	function refreshDevices() {
		setApplyError("");
		if (deviceMode) audioDevices.retry();
	}

	function selectDevice(uid: string) {
		setDeviceUID(uid);
		setPair(1);
	}

	return (
		<div className="min-w-0" data-testid="input-audio-settings">
			<h3 className="text-sm font-semibold text-on-surface break-words">
				{input.name}
			</h3>
			{input.detail && (
				<p className="mt-1 text-xs text-on-surface-variant break-words">
					{input.detail}
				</p>
			)}
			<fieldset
				disabled={!selected || busy}
				className="mt-4 space-y-2 disabled:opacity-60"
			>
				<legend className="sr-only">Capture scope</legend>
				<CaptureScopeOption
					name={scopeName}
					checked={!deviceMode}
					onSelect={() => setDeviceMode(false)}
					title="Application audio"
					description="Default capture"
				/>
				{onSetInputDevice && (
					<CaptureScopeOption
						name={scopeName}
						checked={deviceMode}
						onSelect={() => setDeviceMode(true)}
						title="Specific channel pair"
						description="Choose a routed audio device"
					/>
				)}
				{deviceMode && (
					<div className="pt-2">
						<DevicePairPicker
							inputId={input.id}
							devices={audioDevices.devices}
							deviceUID={deviceUID}
							pair={pair}
							loading={audioDevices.loading}
							failed={Boolean(audioDevices.error)}
							onSelectDevice={selectDevice}
							onSelectPair={setPair}
						/>
						<p className="mt-3 text-xs leading-relaxed text-on-surface-variant">
							Captures everything routed into this device pair, including other
							applications. Pair routing can’t be inferred from a window.
						</p>
					</div>
				)}
			</fieldset>
			{!deviceMode && (
				<p className="mt-3 text-xs leading-relaxed text-on-surface-variant">
					Selecting a window on macOS captures audio from its application. Other
					windows in the same application may share this audio.
				</p>
			)}
			{!selected && (
				<p className="mt-3 text-xs text-on-surface-variant">
					Select this input to change its audio settings.
				</p>
			)}
			{error && (
				<div role="alert" className="mt-3 break-words text-xs text-rose-300">
					{error}
					<button
						type="button"
						onClick={refreshDevices}
						className="mt-2 flex items-center gap-1 text-primary"
					>
						<MaterialIcon name="refresh" className="text-sm" />
						Refresh devices
					</button>
				</div>
			)}
			{onSetInputDevice && selected && (
				<button
					type="button"
					onClick={() => void apply()}
					disabled={busy || audioDevices.loading || !changed}
					className="btn-primary mt-4 w-full text-sm disabled:opacity-40"
					data-testid="apply-audio-settings"
				>
					{busy ? "Starting capture…" : "Apply audio settings"}
				</button>
			)}
		</div>
	);
}
