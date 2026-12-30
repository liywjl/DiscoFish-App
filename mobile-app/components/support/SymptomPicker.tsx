import { SUPPORT_SYMPTOMS, type SupportSymptom } from "@discofish/protocol";
import { Pressable, Text, View } from "react-native";
import { styles } from "./styles";

type SymptomPickerProps = {
	selected: SupportSymptom;
	disabled: boolean;
	onSelect: (symptom: SupportSymptom) => void;
};

const SYMPTOM_LABELS: Record<SupportSymptom, string> = {
	"no-audio": "No audio",
	stuttering: "Stuttering",
	connection: "Connection",
	capture: "Capture",
	crash: "Crash",
	other: "Other",
};

export function SymptomPicker({
	selected,
	disabled,
	onSelect,
}: SymptomPickerProps) {
	return (
		<View style={styles.section}>
			<Text style={styles.sectionTitle}>What went wrong?</Text>
			<View style={styles.options}>
				{SUPPORT_SYMPTOMS.map((symptom) => {
					const isSelected = symptom === selected;
					return (
						<Pressable
							key={symptom}
							accessibilityRole="button"
							accessibilityState={{ selected: isSelected }}
							disabled={disabled}
							style={[styles.choice, isSelected && styles.choiceSelected]}
							onPress={() => onSelect(symptom)}
						>
							<Text style={styles.choiceText}>{SYMPTOM_LABELS[symptom]}</Text>
						</Pressable>
					);
				})}
			</View>
		</View>
	);
}
