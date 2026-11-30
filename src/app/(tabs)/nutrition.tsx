import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { CircleButton } from '../../components/ui/CircleButton';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { PlanTab } from '../../components/nutrition/PlanTab';
import { RulesTab } from '../../components/nutrition/RulesTab';
import { IngredientSearchTab } from '../../components/nutrition/IngredientSearchTab';
import { RemindersModal } from '../../components/nutrition/RemindersModal';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space } from '../../theme/tokens';

// Same max width as the other screens
const MAX_CONTENT_WIDTH = 1200;

type NutritionTab = 'plan' | 'rules' | 'search';

export default function NutritionScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useTranslation();
  const [tab, setTab] = useState<NutritionTab>('rules');
  const [showReminders, setShowReminders] = useState(false);
  const [reminderPreset, setReminderPreset] = useState<'b12' | 'omega3' | null>(null);

  const handleOpenPreset = (preset: 'b12' | 'omega3') => {
    setReminderPreset(preset);
    setShowReminders(true);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.mainWrapper}>
        <ScreenHeader
          title={t('nutrition.title')}
          subtitle={t('nutrition.subtitle')}
          actions={
            <CircleButton
              size="M"
              variant="plain"
              icon="notifications-outline"
              onPress={() => {
                setReminderPreset(null);
                setShowReminders(true);
              }}
              accessibilityLabel={t('nutrition.reminders.openA11y')}
            />
          }
        />
        <View style={styles.selector}>
          <SegmentedControl
            options={[
              { key: 'rules', label: t('nutrition.tabs.rules') },
              { key: 'search', label: t('nutrition.tabs.search') },
              { key: 'plan', label: t('nutrition.tabs.plan') },
            ]}
            value={tab}
            onChange={key => setTab(key as NutritionTab)}
            accessibilityLabel={t('nutrition.tabs.a11y')}
            size="M"
          />
        </View>
        {tab === 'plan' && <PlanTab />}
        {tab === 'rules' && <RulesTab onOpenReminderPreset={handleOpenPreset} />}
        {tab === 'search' && <IngredientSearchTab />}

        <RemindersModal
          visible={showReminders}
          initialPreset={reminderPreset}
          onClose={() => {
            setShowReminders(false);
            setReminderPreset(null);
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  mainWrapper: { flex: 1, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  selector: { paddingHorizontal: space.xxxl, paddingBottom: space.xl },
});
