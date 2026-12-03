import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';
import { useUiPreferences } from '../../context/UiPreferencesContext';
import { saveLanguage } from '../../services/preferencesService';
import { rescheduleAllReminders } from '../../services/notificationsService';
import { HIDEABLE_TABS } from '../../utils/visibleTabs';
import { RECIPE_CARD_SIZES, type RecipeCardSize } from '../../utils/recipeCardSize';
import { SheetModal } from '../SheetModal';
import { ModalHeader } from './ModalHeader';
import { SectionLabel } from './SectionLabel';
import { SectionTitle } from './SectionTitle';
import { SegmentedControl } from './SegmentedControl';
import { Toggle } from './Toggle';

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
    visibleTabs,
    setTabVisible,
  } = useUiPreferences();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isEnglish = i18n.language.startsWith('en');

  return (
    <SheetModal visible={visible} onClose={onClose} fullScreen>
      <View style={styles.page}>
        <ModalHeader title={t('menu.uiSection')} onClose={onClose} closeLabel={t('common.close')} />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.section}>
            <SectionTitle title={t('menu.language')} subtitle={t('menu.languageDesc')} />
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
          </View>

          <View style={styles.section}>
            <SectionTitle title={t('menu.uiSection')} subtitle={t('menu.uiDesc')} />
            <View style={styles.group}>
              <SectionLabel text={t('menu.theme')} />
              <SegmentedControl
                accessibilityLabel={t('menu.theme')}
                options={(['light', 'dark', 'system'] as const).map(option => ({ key: option, label: t(`menu.theme_${option}`) }))}
                value={themeMode}
                onChange={key => setThemeMode(key as typeof themeMode)}
              />
            </View>
            <View style={styles.subGroup}>
              <SectionLabel text={t('menu.segmentedBackgroundLabel')} />
              <SegmentedControl
                accessibilityLabel={t('menu.segmentedBackgroundLabel')}
                options={[
                  { key: 'on', label: t('menu.segmentedWithBackground') },
                  { key: 'off', label: t('menu.segmentedWithoutBackground') },
                ]}
                value={segmentedBackground ? 'on' : 'off'}
                onChange={key => setSegmentedBackground(key === 'on')}
              />
            </View>
            <View style={styles.subGroup}>
              <SectionLabel text={t('menu.recipeCardSizeLabel')} />
              <SegmentedControl
                accessibilityLabel={t('menu.recipeCardSizeLabel')}
                options={RECIPE_CARD_SIZES.map(size => ({ key: size, label: t(`menu.recipeCardSize_${size}`) }))}
                value={recipeCardSize}
                onChange={key => setRecipeCardSize(key as RecipeCardSize)}
              />
            </View>
            <View style={styles.subGroup}>
              <SectionLabel text={t('menu.pinAllOption')} />
              <View style={styles.pinAllRow}>
                <Text style={styles.pinAllDesc}>{t('menu.pinAllDesc')}</Text>
                <Toggle accessibilityLabel={t('menu.pinAllOption')} value={pinAllOption} onValueChange={setPinAllOption} />
              </View>
            </View>
            <View style={styles.subGroup}>
              <SectionLabel text={t('menu.visibleTabs')} />
              <Text style={styles.pinAllDesc}>{t('menu.visibleTabsDesc')}</Text>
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
          </View>
        </ScrollView>
      </View>
    </SheetModal>
  );
}

const createStyles = (c: Palette) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: space.huge, paddingBottom: space.huge },
    section: { marginBottom: space.xxxl },
    group: { gap: space.md, marginBottom: space.md },
    subGroup: { gap: space.sm, marginTop: space.xl, marginBottom: space.md },
    pinAllRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    pinAllDesc: { flex: 1, fontSize: text.caption, color: c.textSecondary, lineHeight: 18 },
  });
