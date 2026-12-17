import { AppIcon } from '../ui/AppIcon';
import { useMemo, type ComponentProps } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { TabScrollView } from '../TabScrollViews';
import { Card } from '../ui/Card';
import { SectionTitle } from '../ui/SectionTitle';
import { CircleButton } from '../ui/CircleButton';
import { Button } from '../ui/Button';
import { useTheme } from '../../context/ThemeContext';
import { VEGPLATE_RULES, VEGPLATE_SOURCE_URL, type VegplateRule } from '../../constants/vegplateRules';
import type { Palette } from '../../theme/palette';
import type { ReminderPresetId } from '../../types/reminder';
import { icon, space, text } from '../../theme/tokens';

export interface RulesTabProps {
  configuredPresets?: readonly ReminderPresetId[];
  onOpenReminderPreset?: (preset: ReminderPresetId) => void; // not configured yet -> editor on that preset
  onOpenReminders?: () => void; // configured -> general list
}

// Golden rules of the VegPlate method (read only), with a link to the source
export function RulesTab({ configuredPresets = [], onOpenReminderPreset, onOpenReminders }: RulesTabProps = {}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useTranslation();

  return (
    <TabScrollView contentContainerStyle={styles.content}>
      <View style={styles.titleRow}>
        <View style={styles.titleText}>
          <SectionTitle title={t('nutrition.rules.title')} subtitle={t('nutrition.rules.subtitle')} />
        </View>
        <CircleButton
          size="M"
          variant="plain"
          icon="open-outline"
          onPress={() => Linking.openURL(VEGPLATE_SOURCE_URL)}
          accessibilityLabel={t('nutrition.rules.sourceA11y')}
        />
      </View>
      {VEGPLATE_RULES.map(rule => (
        <RuleCard
          key={rule.id}
          rule={rule}
          styles={styles}
          configuredPresets={configuredPresets}
          onOpenReminderPreset={onOpenReminderPreset}
          onOpenReminders={onOpenReminders}
        />
      ))}
      <HydrationCard
        styles={styles}
        configuredPresets={configuredPresets}
        onOpenReminderPreset={onOpenReminderPreset}
        onOpenReminders={onOpenReminders}
      />
    </TabScrollView>
  );
}

interface ReminderActionProps {
  preset: ReminderPresetId;
  styles: ReturnType<typeof makeStyles>;
  configuredPresets: readonly ReminderPresetId[];
  onOpenReminderPreset?: (preset: ReminderPresetId) => void;
  onOpenReminders?: () => void;
}

// Reminder button of a card: opens the editor on the preset, or the general list once it is configured
function ReminderAction({ preset, styles, configuredPresets, onOpenReminderPreset, onOpenReminders }: ReminderActionProps) {
  const { t } = useTranslation();
  return (
    <View style={styles.reminderAction}>
      {configuredPresets.includes(preset) ? (
        <Button
          variant="secondary"
          size="M"
          icon="checkmark-circle-outline"
          label={t('nutrition.reminders.configured')}
          onPress={() => onOpenReminders?.()}
        />
      ) : onOpenReminderPreset ? (
        <Button
          variant="ghost"
          size="M"
          icon="notifications-outline"
          label={t('nutrition.reminders.setReminder')}
          onPress={() => onOpenReminderPreset(preset)}
        />
      ) : null}
    </View>
  );
}

interface RuleCardProps {
  rule: VegplateRule;
  styles: ReturnType<typeof makeStyles>;
  configuredPresets: readonly ReminderPresetId[];
  onOpenReminderPreset?: (preset: ReminderPresetId) => void;
  onOpenReminders?: () => void;
}

// One rule: icon, title, description and its items (numbered keys in i18n)
function RuleCard({ rule, styles, configuredPresets, onOpenReminderPreset, onOpenReminders }: RuleCardProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const base = `nutrition.rules.${rule.id}`;
  const items = Array.from({ length: rule.items }, (_, i) => t(`${base}.item${i + 1}`));
  const animalNote = t(`${base}.animalNote`, { defaultValue: '' });
  const presetKey: ReminderPresetId | null =
    rule.id === 'b12' ? 'b12' : rule.id === 'fats' ? 'omega3' : null;

  return (
    <Card padding="xxl" style={styles.card}>
      <View style={styles.header}>
        <AppIcon name={rule.icon as ComponentProps<typeof Ionicons>['name']} size={icon.xl} color={colors.primaryText} />
        <Text style={styles.title}>{t(`${base}.title`)}</Text>
      </View>
      <Text style={styles.body}>{t(`${base}.body`)}</Text>
      <View style={styles.items}>
        {items.map((item, i) => (
          <View key={i} style={styles.item}>
            <Text style={styles.bullet}>•</Text>
            <Text style={styles.itemText}>{item}</Text>
          </View>
        ))}
      </View>
      {animalNote ? <Text style={styles.note}>{animalNote}</Text> : null}
      {rule.supplement && presetKey ? (
        <ReminderAction
          preset={presetKey}
          styles={styles}
          configuredPresets={configuredPresets}
          onOpenReminderPreset={onOpenReminderPreset}
          onOpenReminders={onOpenReminders}
        />
      ) : null}
    </Card>
  );
}

// Hydration advice: no daily litre target, because the WHO publishes none for adults (see the footnote)
function HydrationCard({ styles, configuredPresets, onOpenReminderPreset, onOpenReminders }: Omit<ReminderActionProps, 'preset'>) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const items = [1, 2, 3, 4].map(i => t(`nutrition.hydration.item${i}`));

  return (
    <Card padding="xxl" style={styles.card}>
      <View style={styles.header}>
        <AppIcon name="water-outline" size={icon.xl} color={colors.primaryText} />
        <Text style={styles.title}>{t('nutrition.hydration.title')}</Text>
      </View>
      <Text style={styles.body}>{t('nutrition.hydration.body')}</Text>
      <View style={styles.items}>
        {items.map((item, i) => (
          <View key={i} style={styles.item}>
            <Text style={styles.bullet}>•</Text>
            <Text style={styles.itemText}>{item}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.note}>{t('nutrition.hydration.footnote')}</Text>
      <ReminderAction
        preset="water"
        styles={styles}
        configuredPresets={configuredPresets}
        onOpenReminderPreset={onOpenReminderPreset}
        onOpenReminders={onOpenReminders}
      />
    </Card>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  content: { paddingHorizontal: space.xxxl, gap: space.xl },
  // Source button on the right of the section heading
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  titleText: { flex: 1 },
  card: { gap: space.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1, fontSize: text.heading, fontWeight: '700', color: colors.text },
  body: { fontSize: text.body, color: colors.textSecondary, lineHeight: 20 },
  items: { gap: space.sm },
  item: { flexDirection: 'row', gap: space.md },
  bullet: { fontSize: text.body, color: colors.primaryText, fontWeight: '700' },
  itemText: { flex: 1, fontSize: text.body, color: colors.text, lineHeight: 20 },
  note: { fontSize: text.caption, color: colors.textMuted, fontStyle: 'italic' },
  reminderAction: {
    alignSelf: 'stretch',
    marginTop: space.xs,
  },
});
