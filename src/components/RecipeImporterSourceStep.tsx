import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { text, icon, cardRadius, elevation, radius, size as sizes, space } from '../theme/tokens';
import { AppTextField } from './ui/AppTextField';
import { AppIcon } from './ui/AppIcon';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { CircleButton } from './ui/CircleButton';
import { Divider } from './ui/Divider';
import { InlineNotice } from './ui/InlineNotice';
import { Pill } from './ui/Pill';
import { SectionTitle } from './ui/SectionTitle';
import { SegmentedControl } from './ui/SegmentedControl';

export type RecipeImporterTab = 'text' | 'photo';

export interface CapturedPage {
  uri: string;
  base64: string;
  mimeType: string;
}

interface RecipeImporterSourceStepProps {
  activeTab: RecipeImporterTab;
  onTabChange: (tab: RecipeImporterTab) => void;
  inputText: string;
  onInputTextChange: (value: string) => void;
  errorMessage: string | null;
  pages: CapturedPage[];
  onRemovePage: (index: number) => void;
  onRemoveAllPages: () => void;
  onTakePhoto: () => void;
  onPickImage: () => void;
  onPasteText: () => void;
  wantVegetarian: boolean;
  onWantVegetarianChange: (value: boolean) => void;
  wantVegan: boolean;
  onWantVeganChange: (value: boolean) => void;
  loading: boolean;
  loadingMessage: string;
  onStartParsing: () => void;
}

/** Input step for text, URLs, recipe photos, and requested diet variants. */
export function RecipeImporterSourceStep({
  activeTab,
  onTabChange,
  inputText,
  onInputTextChange,
  errorMessage,
  pages,
  onRemovePage,
  onRemoveAllPages,
  onTakePhoto,
  onPickImage,
  onPasteText,
  wantVegetarian,
  onWantVegetarianChange,
  wantVegan,
  onWantVeganChange,
  loading,
  loadingMessage,
  onStartParsing,
}: RecipeImporterSourceStepProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const variantSummaryKey = wantVegetarian && wantVegan
    ? 'both'
    : wantVegan ? 'vegan' : wantVegetarian ? 'vegetarian' : 'none';

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <View style={styles.tabBar}>
        <SegmentedControl
          accessibilityLabel={t('recipeImporter.tabsLabel')}
          options={[
            { key: 'text', label: t('recipeImporter.tabText'), icon: 'document-text' },
            { key: 'photo', label: t('recipeImporter.tabPhoto'), icon: 'camera' },
          ]}
          value={activeTab}
          onChange={key => onTabChange(key as RecipeImporterTab)}
        />
      </View>

      {errorMessage && (
        <View style={styles.errorBox}>
          <InlineNotice tone="danger" icon="alert-circle" text={errorMessage} />
        </View>
      )}

      {activeTab === 'text' && (
        <Card elevation={1} style={styles.inputSection}>
          <View style={styles.inputHeaderRow}>
            <View style={styles.sectionTitleWrap}>
              <SectionTitle title={t('recipeImporter.pasteTextTitle')} subtitle={t('recipeImporter.pasteHint')} />
            </View>
          </View>
          <AppTextField
            style={styles.textAreaField}
            multiline
            numberOfLines={8}
            placeholder={t('recipeImporter.pastePlaceholder')}
            value={inputText}
            onChangeText={onInputTextChange}
          />
          <View style={styles.pasteAction}>
            <Button
              variant="secondary"
              size="M"
              icon="clipboard-outline"
              label={t('recipeImporter.paste')}
              onPress={onPasteText}
            />
          </View>
        </Card>
      )}

      {activeTab === 'photo' && (
        <Card elevation={1} style={styles.inputSection}>
          <View style={styles.inputHeaderRow}>
            <View style={styles.sectionTitleWrap}>
              <SectionTitle title={t('recipeImporter.bookPagesTitle')} subtitle={t('recipeImporter.photoHint')} />
            </View>
            {pages.length > 0 && (
              <Button
                variant="danger"
                size="M"
                icon="trash-can-outline"
                iconFamily="materialCommunity"
                label={t('recipeImporter.removeAll')}
                onPress={onRemoveAllPages}
              />
            )}
          </View>

          {pages.length > 0 ? (
            <View style={styles.pagesContainer}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pagesScrollList}>
                {pages.map((page, index) => (
                  <View key={page.uri + index} style={styles.pageCard}>
                    <Image source={{ uri: page.uri }} style={styles.pageThumbnail} contentFit="cover" transition={200} />
                    <View style={styles.pageBadge}>
                      <Pill variant="primary" label={t('recipeImporter.pageBadge', { n: index + 1 })} />
                    </View>
                    <View style={styles.pageDeleteWrap}>
                      <CircleButton
                        size="S"
                        variant="filled"
                        icon="close"
                        accessibilityLabel={t('recipeImporter.remove')}
                        onPress={() => onRemovePage(index)}
                      />
                    </View>
                  </View>
                ))}
              </ScrollView>

              {pages.length < 5 && (
                <View style={styles.appendPageRow}>
                  <View style={styles.buttonFill}>
                    <Button
                      variant="secondary"
                      size="M"
                      icon="camera-outline"
                      label={t('recipeImporter.takePageN', { n: pages.length + 1 })}
                      onPress={onTakePhoto}
                    />
                  </View>
                  <View style={styles.buttonFill}>
                    <Button
                      variant="secondary"
                      size="M"
                      icon="images-outline"
                      label={t('recipeImporter.pickFromGallery')}
                      onPress={onPickImage}
                    />
                  </View>
                </View>
              )}

              <View style={styles.pagesHintBox}>
                <View style={styles.bannerIconSlot}>
                  <AppIcon name="information-circle-outline" size={icon.sm} color={colors.primaryText} />
                </View>
                <Text style={styles.pagesHintText}>
                  {pages.length === 1
                    ? t('recipeImporter.onePageHint')
                    : t('recipeImporter.pagesHint', { count: pages.length })}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.photoActionsRow}>
              <View style={styles.photoActionCol}>
                <Button variant="secondary" size="M" icon="camera-outline" label={t('recipeImporter.takeFirstPage')} onPress={onTakePhoto} />
                <Text style={styles.photoActionSub}>{t('recipeImporter.withCamera')}</Text>
              </View>
              <View style={styles.photoActionCol}>
                <Button variant="secondary" size="M" icon="images-outline" label={t('recipeImporter.chooseFromGallery')} onPress={onPickImage} />
                <Text style={styles.photoActionSub}>{t('recipeImporter.multiPages')}</Text>
              </View>
            </View>
          )}
        </Card>
      )}

      <Card elevation={2} padding="xxl" style={styles.dietCard}>
        <DietSwitchRow
          icon={<AppIcon name="food-drumstick-off-outline" iconFamily="materialCommunity" size={icon.md} color={wantVegetarian ? colors.onPrimary : colors.primaryText} />}
          title={t('recipeImporter.vegetarianVersion')}
          hint={t('recipeImporter.vegetarianHint')}
          value={wantVegetarian}
          disabled={loading}
          onValueChange={onWantVegetarianChange}
          styles={styles}
          colors={colors}
        />
        <Divider marginVertical="xl" />
        <DietSwitchRow
          icon={<AppIcon name="leaf" size={icon.md} color={wantVegan ? colors.onPrimary : colors.primaryText} />}
          title={t('recipeImporter.veganVersion')}
          hint={t('recipeImporter.veganHint')}
          value={wantVegan}
          disabled={loading}
          onValueChange={onWantVeganChange}
          styles={styles}
          colors={colors}
        />
        <View style={styles.dietSummary}>
          <View style={styles.bannerIconSlot}>
            <AppIcon name="information-circle-outline" size={icon.sm} color={colors.primaryText} />
          </View>
          <Text style={styles.dietSummaryText}>{t(`recipeImporter.variantSummary.${variantSummaryKey}`)}</Text>
        </View>
      </Card>

      <Button
        variant="primary"
        size="L"
        icon={loading ? undefined : 'sparkles'}
        label={loading
          ? loadingMessage
          : activeTab === 'photo' && pages.length > 1
            ? t('recipeImporter.extractFromPages', { count: pages.length })
            : t('recipeImporter.extractRecipe')}
        onPress={onStartParsing}
        disabled={loading}
      />
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  scrollContent: { padding: 18, paddingBottom: 40, paddingTop: space.none },
  tabBar: { marginBottom: space.xxxl },
  errorBox: { marginBottom: space.xxxl },
  inputSection: { padding: 18, marginBottom: space.huge },
  inputHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: space.sm,
  },
  sectionTitleWrap: { flex: 1, marginRight: space.md },
  pasteAction: { alignItems: 'flex-end', marginTop: space.md },
  textAreaField: { minHeight: 170 },
  photoActionsRow: { flexDirection: 'row', gap: space.xl },
  photoActionCol: { flex: 1, gap: space.sm },
  photoActionSub: { fontSize: text.label, color: colors.textMuted, marginTop: -2, textAlign: 'center' },
  pagesContainer: { gap: space.xl },
  pagesScrollList: { flexDirection: 'row', paddingVertical: space.xs, gap: space.xl },
  pageCard: {
    width: 140,
    height: 180,
    borderRadius: cardRadius,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
    ...elevation(2, colors),
  },
  pageThumbnail: { width: '100%', height: '100%' },
  pageBadge: { position: 'absolute', bottom: 8, left: 8 },
  pageDeleteWrap: { position: 'absolute', top: 6, right: 6 },
  appendPageRow: { flexDirection: 'row', gap: space.lg },
  buttonFill: { flex: 1 },
  bannerIconSlot: { height: 17, justifyContent: 'center' },
  pagesHintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    borderRadius: radius.sm,
  },
  pagesHintText: { flex: 1, fontSize: text.caption, color: colors.text, lineHeight: 17, fontWeight: '500' },
  dietCard: { marginBottom: space.xxxl },
  dietRow: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  dietIconCircle: {
    width: sizes.circle.S,
    height: sizes.circle.S,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  dietIconCircleActive: { backgroundColor: colors.primary },
  dietTextBox: { flex: 1 },
  dietTitle: { fontSize: text.title, fontWeight: '700', color: colors.text },
  dietHint: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 17, marginTop: 2 },
  dietSummary: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    marginTop: space.xxl,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  dietSummaryText: { flex: 1, fontSize: text.caption, color: colors.primaryText, lineHeight: 17 },
});

type SourceStepStyles = ReturnType<typeof makeStyles>;

function DietSwitchRow({
  icon: rowIcon,
  title,
  hint,
  value,
  disabled,
  onValueChange,
  styles,
  colors,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  value: boolean;
  disabled: boolean;
  onValueChange: (value: boolean) => void;
  styles: SourceStepStyles;
  colors: Palette;
}) {
  return (
    <View style={styles.dietRow}>
      <View style={[styles.dietIconCircle, value && styles.dietIconCircleActive]}>{rowIcon}</View>
      <View style={styles.dietTextBox}>
        <Text style={styles.dietTitle}>{title}</Text>
        <Text style={styles.dietHint}>{hint}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.borderStrong, true: colors.primary }}
        thumbColor={colors.onPrimary}
        ios_backgroundColor={colors.borderStrong}
      />
    </View>
  );
}
