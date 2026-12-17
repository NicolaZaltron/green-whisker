import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space } from '../../theme/tokens';
import { useUiPreferences } from '../../context/UiPreferencesContext';
import { saveLanguage } from '../../services/preferencesService';
import { rescheduleAllReminders } from '../../services/notificationsService';
import { HIDEABLE_TABS } from '../../utils/visibleTabs';
import { RECIPE_CARD_SIZES, type RecipeCardSize } from '../../utils/recipeCardSize';
import { SheetModal } from '../SheetModal';
import { ModalHeader } from './ModalHeader';
import { SegmentedControl } from './SegmentedControl';
import { Toggle } from './Toggle';
import { Button } from './Button';
import { ListRow } from './ListRow';
import { SettingsModalContent, SettingsCard } from './SettingsLayout';

interface UserInterfaceSettingsModalProps {
  visible: boolean;
  onClose: () => void;
}

export function UserInterfaceSettingsModal({ visible, onClose }: UserInterfaceSettingsModalProps) {
  const { t, i18n } = useTranslation();
  const { mode: themeMode, setMode: setThemeMode, colors } = useTheme();
  const {
    segmentedBackground,
    setSegmentedBackground,
    pinAllOption,
    setPinAllOption,
    recipeCardSize,
    setRecipeCardSize,
    keepScreenAwakeInRecipe,
    setKeepScreenAwakeInRecipe,
    visibleTabs,
    setTabVisible,
    dismissedNotices,
    resetDismissedNotices,
  } = useUiPreferences();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isEnglish = i18n.language.startsWith('en');

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('menu.uiSection')} onClose={onClose} closeLabel={t('common.close')} />
        <SettingsModalContent keyboardShouldPersistTaps="handled">
          <SettingsCard title={t('menu.language')} subtitle={t('menu.languageDesc')}>
            <SegmentedControl
              accessibilityLabel={t('menu.language')}
              options={[
                { key: 'it', label: '🇮🇹 IT' },
                { key: 'en', label: '🇬🇧 EN' },
              ]}
              value={isEnglish ? 'en' : 'it'}
              onChange={lng => {
                i18n.changeLanguage(lng);
                saveLanguage(lng as 'it' | 'en').catch(e => console.warn('Impossibile salvare la lingua', e));
                rescheduleAllReminders().catch(() => {});
              }}
            />
          </SettingsCard>

          <SettingsCard title={t('menu.theme')}>
            <SegmentedControl
              accessibilityLabel={t('menu.theme')}
              options={(['light', 'dark', 'system'] as const).map(option => ({ key: option, label: t(`menu.theme_${option}`) }))}
              value={themeMode}
              onChange={key => setThemeMode(key as typeof themeMode)}
            />
          </SettingsCard>

          <SettingsCard title={t('menu.segmentedBackgroundLabel')}>
            <SegmentedControl
              accessibilityLabel={t('menu.segmentedBackgroundLabel')}
              options={[
                { key: 'on', label: t('menu.segmentedWithBackground') },
                { key: 'off', label: t('menu.segmentedWithoutBackground') },
              ]}
              value={segmentedBackground ? 'on' : 'off'}
              onChange={key => setSegmentedBackground(key === 'on')}
            />
          </SettingsCard>

          <SettingsCard title={t('menu.recipeCardSizeLabel')}>
            <View style={styles.controls}>
              <SegmentedControl
                accessibilityLabel={t('menu.recipeCardSizeLabel')}
                options={RECIPE_CARD_SIZES.map(size => ({ key: size, label: t(`menu.recipeCardSize_${size}`) }))}
                value={recipeCardSize}
                onChange={key => setRecipeCardSize(key as RecipeCardSize)}
              />
            </View>
          </SettingsCard>

          <SettingsCard cardPadding="none">
            <ListRow
              variant="plain"
              title={t('menu.keepScreenAwakeInRecipe')}
              subtitle={t('menu.keepScreenAwakeInRecipeDesc')}
              trailing={(
                <Toggle
                  accessibilityLabel={t('menu.keepScreenAwakeInRecipe')}
                  value={keepScreenAwakeInRecipe}
                  onValueChange={setKeepScreenAwakeInRecipe}
                />
              )}
            />
          </SettingsCard>

          <SettingsCard cardPadding="none">
            <ListRow
              variant="plain"
              title={t('menu.pinAllOption')}
              subtitle={t('menu.pinAllDesc')}
              trailing={(
                <Toggle
                  accessibilityLabel={t('menu.pinAllOption')}
                  value={pinAllOption}
                  onValueChange={setPinAllOption}
                />
              )}
            />
          </SettingsCard>

          <SettingsCard title={t('menu.visibleTabs')} subtitle={t('menu.visibleTabsDesc')}>
            <View style={styles.controls}>
              <SegmentedControl
                multiple
                accessibilityLabel={t('menu.visibleTabs')}
                options={HIDEABLE_TABS.map(tab => ({ key: tab, label: t(`tabs.${tab}`) }))}
                values={HIDEABLE_TABS.filter(tab => visibleTabs[tab])}
                onChange={selected => HIDEABLE_TABS.forEach(tab => {
                  const tabVisible = selected.includes(tab);
                  if (tabVisible !== visibleTabs[tab]) setTabVisible(tab, tabVisible);
                })}
              />
            </View>
          </SettingsCard>

          <SettingsCard title={t('menu.dismissedNotices')} subtitle={t('menu.dismissedNoticesDesc')}>
            <View style={styles.controls}>
              <Button
                size="L"
                variant="secondary"
                icon="refresh-outline"
                label={t('menu.showDismissedNotices')}
                onPress={resetDismissedNotices}
                disabled={dismissedNotices.length === 0}
              />
            </View>
          </SettingsCard>
        </SettingsModalContent>
      </View>
    </SheetModal>
  );
}

const createStyles = (c: Palette) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: c.background },
    controls: { gap: space.md },
    pinAllRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  });
