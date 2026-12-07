import '../utils/devWarnings';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, useColorScheme } from 'react-native';
import { Stack, SplashScreen, ThemeProvider as NavThemeProvider, DefaultTheme } from 'expo-router';
import type { Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { initDatabase } from '../db/database';
import { loadCatalog } from '../services/recipeCatalog';
import { seedIngredientsV2 } from '../services/ingredientsService';
import { seedNonFoodV1 } from '../services/nonFoodService';
import { seedBundledRecipesV1, seedReadyMealsV2 } from '../services/catalogSeedService';
import { cleanupRecipesV1 } from '../services/recipeCleanupService';
import { seedOutOfHomeOptions } from '../services/outOfHomeService';
import { rescheduleAllReminders } from '../services/notificationsService';
import { startSyncScheduler } from '../services/syncScheduler';

import { FavoritesProvider } from '../context/FavoritesContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { UiPreferencesProvider } from '../context/UiPreferencesContext';
import { darkPalette, lightPalette } from '../theme/palette';
import type { Palette } from '../theme/palette';
import { restoreSavedLanguage } from '../i18n';
import { logPerformanceEvent, measurePerformance, startPerformanceSpan } from '../utils/performanceLogging';
import { useTranslation } from 'react-i18next';
import { cardRadius, display, elevation, icon, radius, space, text } from '../theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});


// Status bar icons according to the chosen theme
function ThemedStatusBar() {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

// Navigation theme from the chosen palette, so scenes and tab bar do not follow the system scheme
function ThemedNavigation({ children }: { children: React.ReactNode }) {
  const { isDark, colors } = useTheme();
  const navTheme = useMemo<Theme>(() => ({
    ...DefaultTheme,
    dark: isDark,
    colors: {
      ...DefaultTheme.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
    },
  }), [isDark, colors]);
  return <NavThemeProvider value={navTheme}>{children}</NavThemeProvider>;
}

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  const { t } = useTranslation();
  // ErrorBoundary replaces the root layout, so it is outside ThemeProvider and useTheme
  // is not available: we use the system scheme with the same palettes.
  const scheme = useColorScheme();
  const colors = scheme === 'dark' ? darkPalette : lightPalette;
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <SafeAreaView style={styles.errorContainer}>
      <View style={styles.errorCard}>
        <View style={styles.errorIconCircle}>
          <Ionicons name="alert-circle-outline" size={display.lg} color={colors.danger} />
        </View>
        <Text style={styles.errorTitle}>{t('errors.somethingWentWrong')}</Text>
        <Text style={styles.errorMessage}>
          {error?.message || t('errors.unexpectedLoading')}
        </Text>
        <TouchableOpacity style={styles.retryButton} onPress={retry} activeOpacity={0.8}>
          <Ionicons name="refresh" size={icon.md} color={colors.onPrimary} style={{ marginRight: space.md }} />
          <Text style={styles.retryButtonText}>{t('errors.retry')}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

export default function RootLayout() {
  const [appIsReady, setAppIsReady] = useState(false);
  const [startupFailed, setStartupFailed] = useState(false);
  const { t } = useTranslation();
  const scheme = useColorScheme();
  const startupColors = scheme === 'dark' ? darkPalette : lightPalette;

  // Shopping sync while the app is open (no-op while sync is off)
  // Starts once the database is open: a run before that would be skipped
  useEffect(() => {
    if (!appIsReady || startupFailed) return;
    return startSyncScheduler();
  }, [appIsReady, startupFailed]);

  useEffect(() => {
    async function prepare() {
      const startupSpan = startPerformanceSpan('app_startup', 'prepare');
      let failed = false;
      try {
        await measurePerformance('app_startup', 'restore_saved_language', () =>
          restoreSavedLanguage().catch(e => console.warn('Ripristino della lingua non riuscito', e)));
        // 1. Initialize SQLite Database (waits for tables and indexes to be created)
        try {
          await measurePerformance('app_startup', 'initialize_database', initDatabase);
        } catch (dbErr) {
          // On native we do not continue with empty data: we show the startup error
          console.error('Inizializzazione del database fallita:', dbErr);
          failed = true;
          setStartupFailed(true);
          return;
        }

        try {
          await measurePerformance('app_startup', 'cleanup_recipes', cleanupRecipesV1);
        } catch (cleanupErr) {
          console.warn('Pulizia delle ricette non riuscita:', cleanupErr);
        }

        // 2. Load the catalog (and the search index) from the database
        await measurePerformance('app_startup', 'load_recipe_catalog', loadCatalog);

        try {
          await measurePerformance('app_startup', 'seed_ingredients', seedIngredientsV2);
        } catch (seedErr) {
          console.warn('Seed degli ingredienti non riuscito:', seedErr);
        }
        try {
          await measurePerformance('app_startup', 'seed_ready_meals', seedReadyMealsV2);
        } catch (seedErr) {
          console.warn('Seed dei piatti pronti non riuscito:', seedErr);
        }
        try {
          await measurePerformance('app_startup', 'seed_non_food', seedNonFoodV1);
        } catch (seedErr) {
          console.warn('Seed dei prodotti non alimentari non riuscito:', seedErr);
        }
        try {
          await measurePerformance('app_startup', 'seed_out_of_home_options', seedOutOfHomeOptions);
        } catch (seedErr) {
          console.warn('Seed delle opzioni fuori casa non riuscito:', seedErr);
        }
        try {
          await measurePerformance('app_startup', 'seed_bundled_recipes', seedBundledRecipesV1);
        } catch (seedErr) {
          console.warn('Seed delle ricette predefinite non riuscito:', seedErr);
        }

        // Reschedule supplement reminders from kv_store
        const remindersStartedAt = Date.now();
        rescheduleAllReminders().then(() => {
          logPerformanceEvent('app_startup', 'reminders_rescheduled', {
            durationMs: Date.now() - remindersStartedAt,
            ok: true,
          });
        }).catch(e => {
          logPerformanceEvent('app_startup', 'reminders_rescheduled', {
            durationMs: Date.now() - remindersStartedAt,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
          console.warn('Riprogrammazione promemoria non riuscita:', e);
        });
      } catch (err) {
        failed = true;
        console.warn('Errore durante l\'inizializzazione dell\'app:', err);
      } finally {
        setAppIsReady(true);
        startupSpan.mark('app_ready_state_set', { startupFailed: failed });
        await SplashScreen.hideAsync().catch(() => {});
        startupSpan.finish({ appReady: true, startupFailed: failed });
      }
    }

    prepare();
  }, []);

  if (!appIsReady) {
    return null;
  }

  if (startupFailed) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: startupColors.surfaceAlt }}>
          <Text style={{ color: startupColors.text, fontSize: text.title, textAlign: 'center' }}>{t('common.error')}</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
       <UiPreferencesProvider>
        <ThemedStatusBar />
        <FavoritesProvider>
          <ThemedNavigation>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            </Stack>
          </ThemedNavigation>
        </FavoritesProvider>
       </UiPreferencesProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  errorContainer: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: cardRadius,
    padding: 28,
    alignItems: 'center',
    ...elevation(2, colors),
  },
  errorIconCircle: {
    width: 72,
    height: 72,
    borderRadius: radius.full,
    backgroundColor: colors.dangerSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: space.xxxl,
  },
  errorTitle: {
    fontSize: text.page,
    fontWeight: '700',
    color: colors.text,
    marginBottom: space.md,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: text.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingVertical: 13,
    paddingHorizontal: 26,
    borderRadius: radius.md,
  },
  retryButtonText: {
    color: colors.onPrimary,
    fontSize: text.title,
    fontWeight: '600',
  },
});
