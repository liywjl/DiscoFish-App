import { useState } from "react";
import { useAudioInputDevices } from "../../hooks/useAudioInputDevices";
import { deviceSourceOf, hasCaptureChange } from "../../lib/device-capture";
import { errorMessage } from "../../lib/read-error";
import { CaptureError } from "./CaptureError";
import { CaptureScopeNotes } from "./CaptureScopeNotes";
import { CaptureScopeOption } from "./CaptureScopeOption";
import { DevicePairPicker } from "./DevicePairPicker";
import { InputHeading } from "./InputHeading";
import type { InputAudioSettingsProps } from "./types";

export function DeviceCaptureSettings({
	input,
	selected,
	detail,
	onSetInputDevice,
}: InputAudioSettingsProps) {
	const applied = deviceSourceOf(detail);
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
			<InputHeading input={input} />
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
			<CaptureScopeNotes deviceMode={deviceMode} selected={selected} />
			<CaptureError message={error} onRefreshDevices={refreshDevices} />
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
