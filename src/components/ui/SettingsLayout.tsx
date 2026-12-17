import React from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { space, type SpaceSize } from '../../theme/tokens';
import { Card } from './Card';
import { SectionTitle } from './SectionTitle';

export function SettingsModalContent({ contentContainerStyle, children, ...props }: ScrollViewProps) {
  return (
    <ScrollView
      {...props}
      contentContainerStyle={[styles.content, contentContainerStyle]}
    >
      {children}
    </ScrollView>
  );
}

/** A single settings card: its title and description belong to the card's content. */
export function SettingsCard({
  title,
  subtitle,
  cardPadding = 'lg',
  children,
}: {
  title?: string;
  subtitle?: string;
  cardPadding?: SpaceSize;
  children: React.ReactNode;
}) {
  const heading = title ? <SectionTitle title={title} subtitle={subtitle} /> : null;
  return (
    <Card padding={cardPadding}>
      {heading && (cardPadding === 'none' ? <View style={styles.insetHeading}>{heading}</View> : heading)}
      {children}
    </Card>
  );
}

/** Groups multiple related cards under one shared heading. */
export function SettingsGroup({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View>
      <SectionTitle title={title} subtitle={subtitle} />
      <View style={styles.groupCards}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: space.huge,
    paddingTop: space.xl,
    paddingBottom: space.huge,
    gap: space.xl,
  },
  groupCards: {
    gap: space.xl,
  },
  insetHeading: {
    paddingTop: space.lg,
    paddingHorizontal: space.xxxl,
  },
});
