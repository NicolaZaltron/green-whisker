import { useMemo, useState, type ComponentProps } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { TabScrollView } from '../TabScrollViews';
import { Card } from '../ui/Card';
import { InlineNotice } from '../ui/InlineNotice';
import { SectionTitle } from '../ui/SectionTitle';
import { useTheme } from '../../context/ThemeContext';
import { VEGPLATE_RULES, VEGPLATE_SOURCE_URL, type VegplateRule } from '../../constants/vegplateRules';
import type { Palette } from '../../theme/palette';
import { icon, space, text } from '../../theme/tokens';

// Golden rules of the VegPlate method (read only), with a link to the source
export function RulesTab() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useTranslation();
  const [noticeOpen, setNoticeOpen] = useState(true);

  return (
    <TabScrollView contentContainerStyle={styles.content}>
      <SectionTitle title={t('nutrition.rules.title')} subtitle={t('nutrition.rules.subtitle')} />
      {VEGPLATE_RULES.map(rule => (
        <RuleCard key={rule.id} rule={rule} styles={styles} />
      ))}
      {noticeOpen ? (
        <InlineNotice
          tone="caution"
          icon="information-circle-outline"
          text={t('nutrition.rules.disclaimer')}
          onDismiss={() => setNoticeOpen(false)}
          dismissLabel={t('common.close')}
        >
          <Pressable
            onPress={() => Linking.openURL(VEGPLATE_SOURCE_URL)}
            accessibilityRole="link"
            accessibilityLabel={t('nutrition.rules.sourceA11y')}
            style={styles.source}
          >
            <Ionicons name="open-outline" size={icon.sm} color={colors.cautionText} />
            <Text style={styles.sourceText}>{t('nutrition.rules.sourceLabel')}</Text>
          </Pressable>
        </InlineNotice>
      ) : null}
    </TabScrollView>
  );
}

interface RuleCardProps {
  rule: VegplateRule;
  styles: ReturnType<typeof makeStyles>;
}

// One rule: icon, title, description and its items (numbered keys in i18n)
function RuleCard({ rule, styles }: RuleCardProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const base = `nutrition.rules.${rule.id}`;
  const items = Array.from({ length: rule.items }, (_, i) => t(`${base}.item${i + 1}`));
  const animalNote = t(`${base}.animalNote`, { defaultValue: '' });

  return (
    <Card padding="xxl" style={styles.card}>
      <View style={styles.header}>
        <Ionicons name={rule.icon as ComponentProps<typeof Ionicons>['name']} size={icon.xl} color={colors.primaryText} />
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
    </Card>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  content: { paddingHorizontal: space.xxxl, gap: space.xl },
  card: { gap: space.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1, fontSize: text.heading, fontWeight: '700', color: colors.text },
  body: { fontSize: text.body, color: colors.textSecondary, lineHeight: 20 },
  items: { gap: space.sm },
  item: { flexDirection: 'row', gap: space.md },
  bullet: { fontSize: text.body, color: colors.primaryText, fontWeight: '700' },
  itemText: { flex: 1, fontSize: text.body, color: colors.text, lineHeight: 20 },
  note: { fontSize: text.caption, color: colors.textMuted, fontStyle: 'italic' },
  source: { flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'flex-start' },
  sourceText: { fontSize: text.caption, fontWeight: '600', color: colors.cautionText, textDecorationLine: 'underline' },
});
