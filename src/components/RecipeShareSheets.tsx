import React, { useMemo } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { Recipe } from '../types/recipe';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { brandColors, brandTextColors } from '../theme/brandColors';
import { cardRadius, icon, radius, size as sizes, space, text } from '../theme/tokens';
import { AppIcon } from './ui/AppIcon';
import { Button } from './ui/Button';
import { Checkbox } from './ui/Checkbox';
import { CircleButton } from './ui/CircleButton';
import { SheetModal } from './SheetModal';

interface RecipeShareSheetsProps {
  recipe: Recipe;
  servings: number;
  showJson: boolean;
  onCloseJson: () => void;
  jsonCopied: boolean;
  onCopyJson: () => void;
  showShare: boolean;
  onCloseShare: () => void;
  userNote: string;
  includeNotes: boolean;
  onToggleIncludeNotes: () => void;
  onShareTelegram: () => void;
  onShareWhatsApp: () => void;
  onShareNative: () => void;
  onCopyRecipe: () => void;
  onShowJson: () => void;
}

/** JSON and share sheets are isolated from the recipe detail and planner state. */
export function RecipeShareSheets({
  recipe,
  servings,
  showJson,
  onCloseJson,
  jsonCopied,
  onCopyJson,
  showShare,
  onCloseShare,
  userNote,
  includeNotes,
  onToggleIncludeNotes,
  onShareTelegram,
  onShareWhatsApp,
  onShareNative,
  onCopyRecipe,
  onShowJson,
}: RecipeShareSheetsProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const brandText = isDark ? brandTextColors.dark : brandTextColors.light;
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <>
      <SheetModal visible={showJson} onClose={onCloseJson}>
        <View style={styles.jsonCard}>
          <View style={styles.jsonHeader}>
            <Text style={styles.jsonTitle}>{t('recipeDetail.recipeJson')}</Text>
            <CircleButton icon="close" variant="plain" onPress={onCloseJson} accessibilityLabel={t('recipeDetail.close')} />
          </View>
          <ScrollView style={styles.jsonScroll} contentContainerStyle={styles.jsonScrollContent}>
            <Text selectable style={styles.jsonText}>{JSON.stringify(recipe, null, 2)}</Text>
          </ScrollView>
          <View style={styles.jsonCopyBtn}>
            <Button
              size="XL"
              icon={jsonCopied ? 'checkmark' : 'copy-outline'}
              label={jsonCopied ? t('recipeDetail.copied') : t('recipeDetail.copyToClipboard')}
              onPress={onCopyJson}
            />
          </View>
        </View>
      </SheetModal>

      <SheetModal visible={showShare} onClose={onCloseShare}>
        <View style={styles.shareSheet}>
          <View style={styles.shareSheetHeader}>
            <View style={styles.flex}>
              <Text style={styles.shareSheetTitle}>{t('recipeDetail.shareRecipeTitle')}</Text>
              <Text style={styles.shareSheetSub} numberOfLines={1}>
                {t('recipeDetail.shareSubtitle', { title: recipe.title, count: servings })}
              </Text>
            </View>
            <CircleButton icon="close" variant="plain" onPress={onCloseShare} accessibilityLabel={t('common.close')} />
          </View>

          {userNote.trim().length > 0 && (
            <TouchableOpacity style={styles.includeNotesToggle} onPress={onToggleIncludeNotes} activeOpacity={0.7}>
              <View style={styles.includeNotesBox}>
                <Checkbox checked={includeNotes} onToggle={onToggleIncludeNotes} accessibilityLabel={t('recipeDetail.includeNotes')} />
              </View>
              <Text style={styles.includeNotesText}>{t('recipeDetail.includeNotes')}</Text>
            </TouchableOpacity>
          )}

          <View style={styles.shareGrid}>
            <TouchableOpacity style={[styles.shareOption, styles.shareOptionTelegram]} onPress={onShareTelegram} activeOpacity={0.8}>
              <View style={[styles.shareIconCircle, { backgroundColor: brandColors.telegram }]}>
                <AppIcon name="paper-plane" size={icon.md} color={colors.onPrimary} />
              </View>
              <View style={styles.shareOptionTextCol}>
                <Text style={[styles.shareOptionTitle, { color: brandText.telegram }]}>Telegram</Text>
                <Text style={styles.shareOptionSub}>{t('recipeDetail.telegramSub')}</Text>
              </View>
              <AppIcon name="chevron-forward" size={icon.md} color={brandColors.telegram} />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.shareOption, styles.shareOptionWhatsapp]} onPress={onShareWhatsApp} activeOpacity={0.8}>
              <View style={[styles.shareIconCircle, { backgroundColor: brandColors.whatsapp }]}>
                <AppIcon name="logo-whatsapp" size={icon.md} color={colors.onPrimary} />
              </View>
              <View style={styles.shareOptionTextCol}>
                <Text style={[styles.shareOptionTitle, { color: brandText.whatsapp }]}>WhatsApp</Text>
                <Text style={styles.shareOptionSub}>{t('recipeDetail.whatsappSub')}</Text>
              </View>
              <AppIcon name="chevron-forward" size={icon.md} color={brandColors.whatsapp} />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.shareOption, styles.shareOptionNative]} onPress={onShareNative} activeOpacity={0.8}>
              <View style={[styles.shareIconCircle, { backgroundColor: colors.primary }]}>
                <AppIcon name="share-variant" iconFamily="materialCommunity" size={icon.md} color={colors.onPrimary} />
              </View>
              <View style={styles.shareOptionTextCol}>
                <Text style={[styles.shareOptionTitle, { color: colors.primaryText }]}>{t('recipeDetail.otherApps')}</Text>
                <Text style={styles.shareOptionSub}>{t('recipeDetail.systemShareSub')}</Text>
              </View>
              <AppIcon name="chevron-forward" size={icon.md} color={colors.primaryText} />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.shareOption, styles.shareOptionClipboard]} onPress={onCopyRecipe} activeOpacity={0.8}>
              <View style={[styles.shareIconCircle, { backgroundColor: colors.neutralStrong }]}>
                <AppIcon name="copy-outline" size={icon.md} color={colors.onPrimary} />
              </View>
              <View style={styles.shareOptionTextCol}>
                <Text style={[styles.shareOptionTitle, { color: colors.neutralText }]}>{t('recipeDetail.copyRecipeTitle')}</Text>
                <Text style={styles.shareOptionSub}>{t('recipeDetail.copyRecipeSub')}</Text>
              </View>
              <AppIcon name="chevron-forward" size={icon.md} color={colors.neutralIcon} />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.shareOption, styles.shareOptionNative]} onPress={onShowJson} activeOpacity={0.8}>
              <View style={[styles.shareIconCircle, { backgroundColor: colors.primary }]}>
                <AppIcon name="code-slash-outline" size={icon.md} color={colors.onPrimary} />
              </View>
              <View style={styles.shareOptionTextCol}>
                <Text style={[styles.shareOptionTitle, { color: colors.primaryText }]}>{t('recipeDetail.showRecipeJson')}</Text>
                <Text style={styles.shareOptionSub}>{t('recipeDetail.jsonSub')}</Text>
              </View>
              <AppIcon name="chevron-forward" size={icon.md} color={colors.primaryText} />
            </TouchableOpacity>
          </View>
        </View>
      </SheetModal>
    </>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  flex: { flex: 1 },
  jsonCard: { padding: space.xxl },
  jsonHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.lg },
  jsonTitle: { fontSize: text.page, fontWeight: '700', color: colors.text },
  jsonScroll: { flexShrink: 1, minHeight: 200, backgroundColor: colors.surfaceAlt, borderRadius: radius.sm },
  jsonScrollContent: { padding: space.lg },
  jsonText: {
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    fontSize: text.label,
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.sm,
    padding: space.lg,
    textAlignVertical: 'top',
  },
  jsonCopyBtn: { marginTop: space.lg },
  shareSheet: { padding: space.huge, paddingBottom: 32 },
  shareSheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: space.xxxl,
  },
  shareSheetTitle: { fontSize: text.page, fontWeight: '700', color: colors.text },
  shareSheetSub: { fontSize: text.caption, color: colors.textMuted, marginTop: 2 },
  includeNotesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    padding: space.lg,
    borderRadius: radius.sm,
    marginBottom: space.xxxl,
  },
  includeNotesBox: { marginRight: space.md },
  includeNotesText: { fontSize: text.caption, color: colors.text, fontWeight: '500' },
  shareGrid: { gap: space.lg },
  shareOption: { flexDirection: 'row', alignItems: 'center', padding: space.xl, borderRadius: cardRadius, borderWidth: 1 },
  shareOptionTelegram: { backgroundColor: colors.infoSoft, borderColor: colors.infoBorder },
  shareOptionWhatsapp: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
  shareOptionNative: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  shareOptionClipboard: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  shareIconCircle: {
    width: sizes.circle.M,
    height: sizes.circle.M,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: space.xl,
  },
  shareOptionTextCol: { flex: 1 },
  shareOptionTitle: { fontSize: text.title, fontWeight: '700' },
  shareOptionSub: { fontSize: text.caption, color: colors.textMuted, marginTop: 1 },
});
