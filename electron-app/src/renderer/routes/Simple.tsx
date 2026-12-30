import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorBanner } from "@/components/ErrorBanner";
import { InputAvatar } from "@/components/InputAvatar";
import { InputSelectionModal } from "@/components/InputSelectionModal";
import { LogoMark } from "@/components/LogoMark";
import { ListenTabs } from "@/components/listen/ListenTabs";
import { MaterialIcon } from "@/components/MaterialIcon";
import { RemoveInputBadge } from "@/components/RemoveInputBadge";
import { StepCard } from "@/components/StepCard";
import { useChannelAudioLevels } from "@/hooks/useChannelAudioLevels";
import { useHostInfo } from "@/hooks/useHostInfo";
import { useServerErrors } from "@/hooks/useServerErrors";
import { useChannelsContext } from "@/lib/use-channels-context";
import { CapacityNotice } from "../components/CapacityNotice";
import { ChannelMeter } from "../components/ChannelMeter";
import { NetworkSetupHelp } from "../components/NetworkSetupHelp";
import { RecordingSetupButton } from "../components/RecordingSetupButton";
import { SupportReportButton } from "../components/SupportReportButton";
import { UpdateButton } from "../components/UpdateButton";
import { pluralize } from "../lib/utils";

const MAX_VISIBLE_INPUTS = 3;
const INPUTS_SPINNER_DELAY_MS = 200;

const TAGLINE =
	"flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-sm md:text-base font-semibold tracking-tight font-headline text-on-surface-variant";

const OVERFLOW_COUNT =
	"flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-outline-variant/20 bg-surface-lowest text-xs font-semibold text-on-surface-variant";

export default function Simple() {
	const navigate = useNavigate();
	const {
		channels,
		availableInputOptions,
		isLoadingInputs,
		addChannel,
		addInput,
		refreshInputs,
		setInputDevice,
		addMicrophone,
		removeInput,
	} = useChannelsContext();
	const { errors, dismiss: dismissError } = useServerErrors();

	useEffect(() => {
		if (channels.length === 0) {
			addChannel();
		}
	}, [channels.length, addChannel]);

	const channel = channels[0];

	const audioLevels = useChannelAudioLevels();

	const [inputModalOpen, setInputModalOpen] = useState(false);
	const { info: hostInfo, isLoaded: isHostInfoLoaded } = useHostInfo();
	const hostIp = hostInfo?.ip ?? "";
	const isLoadingHostIp = !isHostInfoLoaded;
	const [showInputsSpinner, setShowInputsSpinner] = useState(false);

	useEffect(() => {
		if (!isLoadingInputs) {
			setShowInputsSpinner(false);
			return;
		}
		const t = setTimeout(
			() => setShowInputsSpinner(true),
			INPUTS_SPINNER_DELAY_MS,
		);
		return () => clearTimeout(t);
	}, [isLoadingInputs]);

	if (!channel) {
		return (
			<div
				className="h-screen bg-surface text-on-surface"
				data-testid="simple-page"
			/>
		);
	}

	const hasInputs = channel.inputs.length > 0;
	const loadingInputs = !hasInputs && isLoadingInputs && showInputsSpinner;
	const showInputPrompt = !hasInputs && !loadingInputs;
	const visibleInputs = channel.inputs.slice(0, MAX_VISIBLE_INPUTS);
	const overflowCount = channel.inputs.length - visibleInputs.length;
	const hostIpPlaceholder = isLoadingHostIp ? "Loading…" : "Unavailable";

	return (
		<div
			className="h-full flex flex-col overflow-hidden bg-surface text-on-surface"
			data-testid="simple-page"
		>
			<header className="host-header bg-surface flex items-center w-full h-20 pt-3 px-6 md:px-8 sticky top-0 z-50 border-b border-white/5 drag shrink-0">
				<div className="flex flex-1 min-w-0 no-drag">
					<div
						className="flex items-center gap-1.5 rounded-full border border-outline-variant/20 bg-surface-container-high/70 px-3 py-1.5"
						data-testid="listeners-pill"
					>
						<MaterialIcon
							name="headphones"
							className="text-sm text-secondary"
						/>
						<span className="text-xs font-medium text-on-surface tabular-nums">
							{channel.listeners}
						</span>
						<span className="text-xs text-on-surface-variant">
							{pluralize(channel.listeners, "listener")}
						</span>
					</div>
				</div>
				<div className="flex shrink-0 items-center gap-2 no-drag">
					<LogoMark className="h-8 w-8" />
					<span className="text-xl font-bold tracking-tighter text-on-surface font-headline">
						DiscoFish
					</span>
				</div>
				<div className="flex flex-1 items-center justify-end gap-2 no-drag min-w-0">
					<RecordingSetupButton />
					<SupportReportButton className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-high hover:text-secondary" />
					<button
						type="button"
						onClick={() => navigate("/host/advanced")}
						className="nav-pill"
						data-testid="advanced-button"
					>
						<MaterialIcon name="tune" className="text-base" />
						Advanced
					</button>
				</div>
			</header>

			<ErrorBanner errors={errors} onDismiss={dismissError} />
			<CapacityNotice />

			<div className="simple-content flex-1 min-h-0 no-drag">
				<div className="simple-layout">
					<div className="simple-brand">
						<div className={TAGLINE}>
							<span>Silent disco</span>
							<span className="text-outline-variant/60" aria-hidden="true">
								•
							</span>
							<span>No hardware</span>
							<span className="text-outline-variant/60" aria-hidden="true">
								•
							</span>
							<span>Free forever</span>
						</div>
					</div>

					<div className="simple-steps">
						<StepCard
							n={1}
							accent="primary"
							icon="input"
							title="Select input"
							onClick={() => {
								refreshInputs();
								setInputModalOpen(true);
							}}
							data-testid="step-select-input"
						>
							{loadingInputs && (
								<div
									className="flex flex-col items-center gap-2 py-2 text-center"
									data-testid="inputs-loading"
								>
									<div className="h-6 w-6 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
									<span className="text-sm text-on-surface-variant">
										Finding apps and windows…
									</span>
								</div>
							)}
							{showInputPrompt && (
								<div className="flex flex-col items-center gap-2 py-2 text-center">
									<span className="text-sm text-on-surface-variant">
										Choose audio to broadcast
									</span>
									<span className="text-xs text-primary font-semibold uppercase tracking-widest">
										Tap to choose
									</span>
								</div>
							)}
							{hasInputs && (
								<div className="flex flex-col items-center gap-3">
									<div className="flex items-center justify-center gap-2 flex-wrap">
										{visibleInputs.map((input) => (
											<div
												key={input.streamId}
												className="relative"
												title={input.name}
											>
												<InputAvatar
													name={input.name}
													icon={input.icon}
													className="flex h-8 w-8 items-center justify-center overflow-hidden"
												/>
												<RemoveInputBadge
													name={input.name}
													onRemove={() =>
														removeInput(channel.id, input.streamId)
													}
													revealClassName="group-hover:opacity-100"
												/>
											</div>
										))}
										{overflowCount > 0 ? (
											<div className={OVERFLOW_COUNT}>+{overflowCount}</div>
										) : null}
									</div>
									<ChannelMeter
										inputs={channel.inputs}
										levels={audioLevels}
										width={120}
										height={32}
									/>
								</div>
							)}
						</StepCard>

						<StepCard
							n={2}
							accent="amber"
							icon="language"
							title="Choose your connection"
							data-testid="step-connect-wifi"
						>
							<div className="flex flex-col items-center gap-2 text-center">
								<span className="text-sm text-on-surface-variant">
									Browser: join your computer’s local network. App: connect over
									the internet.
								</span>
								<NetworkSetupHelp />
								<span
									role="status"
									aria-label="Local network address"
									aria-busy={isLoadingHostIp}
									className="min-w-[15ch] max-w-full truncate rounded-md bg-surface-lowest/70 px-2 py-1 text-xs font-mono text-on-surface"
								>
									{hostIp || hostIpPlaceholder}
								</span>
							</div>
						</StepCard>

						<StepCard
							n={3}
							accent="tertiary"
							icon="qr_code_2"
							title="Listen on your phone"
							data-testid="step-visit-page"
						>
							<ListenTabs tabs={["browser", "app"]} />
						</StepCard>
					</div>
				</div>
			</div>

			<UpdateButton className="shrink-0 px-3 pb-2" />

			{inputModalOpen && (
				<InputSelectionModal
					onAddMicrophone={(device, inputChannel) =>
						addMicrophone(channel.id, device, inputChannel)
					}
					onClose={() => setInputModalOpen(false)}
					availableInputs={availableInputOptions}
					selectedInputs={channel.inputs.map(
						(input) => input.sourceId ?? input.streamId,
					)}
					selectedDetails={channel.inputs}
					onSetInputDevice={(sourceId, device, pair) =>
						setInputDevice(channel.id, sourceId, device, pair)
					}
					onAddInput={(sourceId) => addInput(channel.id, sourceId)}
					onRemoveInput={(sourceId) => removeInput(channel.id, sourceId)}
					isLoading={isLoadingInputs}
				/>
			)}
		</div>
	);
}
