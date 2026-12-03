import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { AppTextField } from './ui/AppTextField';
import { Button } from './ui/Button';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { SectionTitle } from './ui/SectionTitle';
import { cardRadius, space, text } from '../theme/tokens';
import {
  SyncError,
  SyncState,
  activateSync,
  createHousehold,
  createInviteCode,
  deactivateSync,
  deleteHousehold,
  getSyncState,
  joinHousehold,
  leaveHousehold,
  signInWithEmail,
  signOutAccount,
  signUpWithEmail,
} from '../services/syncAccount';
import { getDeferredDetails, getLastSyncStatus, syncNow, type DeferredItem } from '../services/syncEngine';

interface SyncAccountSectionProps {
  // Reload the state every time this turns true (the settings page opens)
  visible: boolean;
}

type Confirmation = 'signOut' | 'leave' | 'delete' | null;

// Optional cloud sync, in three groups: the user's account, the household, and the sync of this device.
// Nothing here is needed to use the app offline.
export function SyncAccountSection({ visible }: SyncAccountSectionProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [state, setState] = useState<SyncState | null>(null);
  // Signed-out form: one action at a time, the link below switches between the two
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [deferredList, setDeferredList] = useState<DeferredItem[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Reloads the state after an action (async, so the state is only set from the promise callback)
  const refresh = () =>
    getSyncState()
      .then(setState)
      .catch(e => setMessage(rawMessage(e)));

  useEffect(() => {
    if (!visible) return;
    let active = true;
    getSyncState()
      .then(s => { if (active) setState(s); })
      .catch(e => { if (active) setMessage(rawMessage(e)); });
    return () => { active = false; };
  }, [visible, t]);

  // Runs one action, shows its outcome and reloads the state
  const run = async (action: () => Promise<unknown>, okMessage?: string) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (okMessage) setMessage(okMessage);
      setPassword('');
    } catch (e) {
      const code = e instanceof SyncError ? e.code : 'generic';
      setMessage(t(`sync.errors.${code}`, { defaultValue: t('sync.errors.generic') }));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  if (Platform.OS === 'web') return <Text style={styles.hint}>{t('sync.webUnavailable')}</Text>;
  // The state could not be read yet (or failed): say so and offer a retry, instead of an empty page
  if (!state) {
    return (
      <View style={styles.card}>
        <Text style={styles.hint}>{message || t('sync.loading')}</Text>
        <Button label={t('sync.retry')} variant="secondary" disabled={busy} onPress={() => { setMessage(''); void refresh(); }} />
      </View>
    );
  }
  if (!state.configured) return <Text style={styles.hint}>{t('sync.notConfigured')}</Text>;

  const householdId = state.householdId;
  const feedback = !!message && <Text style={styles.message}>{message}</Text>;

  // ----- Not signed in: only the account group -----
  if (!state.signedIn) {
    return (
      <View>
        <SectionTitle title={t('sync.userSection')} subtitle={t('sync.userSectionDesc')} />
        <View style={styles.card}>
          <Text style={styles.hint}>{t('sync.signedOutHint')}</Text>
          <AppTextField
            value={email}
            onChangeText={setEmail}
            placeholder={t('sync.emailPlaceholder')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={styles.gap} />
          <AppTextField
            value={password}
            onChangeText={setPassword}
            placeholder={t(mode === 'signup' ? 'sync.passwordNewPlaceholder' : 'sync.passwordPlaceholder')}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={styles.gap} />
          {mode === 'signin' ? (
            <Button
              label={t('sync.signIn')}
              disabled={busy || !email || !password}
              onPress={() => run(() => signInWithEmail(email, password), t('sync.signedInOk'))}
            />
          ) : (
            <Button
              label={t('sync.signUp')}
              disabled={busy || !email || password.length < 6}
              onPress={() => run(() => signUpWithEmail(email, password), t('sync.signedUpOk'))}
            />
          )}
          <View style={styles.gap} />
          <Button
            label={t(mode === 'signin' ? 'sync.switchToSignUp' : 'sync.switchToSignIn')}
            icon="swap-horizontal-outline"
            variant="secondary"
            disabled={busy}
            onPress={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setMessage('');
            }}
          />
          {feedback}
        </View>
      </View>
    );
  }

  // ----- Signed in: account, household and sync groups -----
  const hasHousehold = !!householdId;
  return (
    <View>
      {feedback}

      <SectionTitle title={t('sync.userSection')} subtitle={t('sync.userSectionDesc')} />
      <View style={styles.card}>
        <Text style={styles.body}>{t('sync.signedInAs', { email: state.email ?? '' })}</Text>
        <View style={styles.gap} />
        <Button
          label={t('sync.signOut')}
          icon="log-out-outline"
          variant="secondary"
          disabled={busy}
          onPress={() => setConfirmation('signOut')}
        />
      </View>

      <SectionTitle title={t('sync.householdSection')} subtitle={t('sync.householdSectionDesc')} />
      <View style={styles.card}>
        {!hasHousehold && (
          <>
            <Text style={styles.hint}>{t('sync.noHouseholdHint')}</Text>
            <AppTextField
              value={householdName}
              onChangeText={setHouseholdName}
              placeholder={t('sync.householdPlaceholder')}
              autoComplete="off"
              importantForAutofill="no"
              textContentType="none"
            />
            <View style={styles.gap} />
            <Button
              label={t('sync.createHousehold')}
              disabled={busy || !householdName.trim()}
              onPress={() => run(() => createHousehold(householdName))}
            />
            <Text style={styles.label}>{t('sync.orJoin')}</Text>
            <AppTextField
              value={inviteInput}
              onChangeText={setInviteInput}
              placeholder={t('sync.invitePlaceholder')}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              importantForAutofill="no"
              textContentType="none"
            />
            <View style={styles.gap} />
            <Button
              label={t('sync.joinHousehold')}
              variant="secondary"
              disabled={busy || !inviteInput.trim()}
              onPress={() => run(() => joinHousehold(inviteInput))}
            />
          </>
        )}

        {hasHousehold && (
          <>
            <Text style={styles.householdName}>{state.householdName ?? ''}</Text>
            <Text style={styles.hint}>{t(state.role === 'owner' ? 'sync.roleOwner' : 'sync.roleMember')}</Text>
            <Button
              label={t('sync.createInvite')}
              variant="secondary"
              disabled={busy}
              onPress={() => run(async () => setInviteCode(await createInviteCode(householdId as string)))}
            />
            {!!inviteCode && (
              <>
                <Text style={styles.hint}>{t('sync.inviteHint')}</Text>
                <Text style={styles.code} selectable>{inviteCode}</Text>
              </>
            )}
            <View style={styles.gap} />
            <Button
              label={t('sync.leaveHousehold')}
              icon="exit-outline"
              variant="secondary"
              disabled={busy}
              onPress={() => setConfirmation('leave')}
            />
            {state.role === 'owner' && (
              <>
                <View style={styles.gap} />
                <Button
                  label={t('sync.deleteHousehold')}
                  icon="trash-outline"
                  variant="danger"
                  disabled={busy}
                  onPress={() => setConfirmation('delete')}
                />
              </>
            )}
          </>
        )}
      </View>

      {hasHousehold && (
        <>
          <SectionTitle title={t('sync.syncSection')} subtitle={t('sync.syncSectionDesc')} />
          <View style={styles.card}>
            <Text style={styles.body}>{t(state.enabled ? 'sync.syncOn' : 'sync.syncOff')}</Text>
            {state.enabled && <Text style={styles.hint}>{lastRunText(t)}</Text>}
            {state.enabled && state.deferred > 0 && <Text style={styles.hint}>{t('sync.deferred', { count: state.deferred })}</Text>}
            {state.enabled && state.deferred > 0 && (
              <Button
                label={t('sync.showDeferred')}
                variant="secondary"
                disabled={busy}
                onPress={() => { void getDeferredDetails().then(setDeferredList).catch(() => setDeferredList([])); }}
              />
            )}
            {deferredList && deferredList.map(item => (
              <Text key={`${item.entity}:${item.rowId}`} style={styles.hint}>
                {`${item.label}: ${item.missing.length ? 'manca ' + item.missing.join(', ') : 'in attesa di un altro passaggio'}`}
              </Text>
            ))}
            <View style={styles.gap} />
            {state.enabled ? (
              <Button label={t('sync.deactivate')} variant="danger" disabled={busy} onPress={() => run(deactivateSync)} />
            ) : (
              <>
                <Text style={styles.hint}>{t('sync.readyHint')}</Text>
                <Button
                  label={t('sync.activate')}
                  disabled={busy}
                  onPress={() => run(async () => { await activateSync(); await syncNow(); }, t('sync.activatedOk'))}
                />
              </>
            )}
          </View>
        </>
      )}

      <ConfirmDialog
        visible={confirmation === 'signOut'}
        icon="log-out-outline"
        title={t('sync.signOutTitle')}
        body={t('sync.signOutBody')}
        confirmLabel={t('sync.signOut')}
        cancelLabel={t('sync.cancel')}
        onConfirm={() => { setConfirmation(null); void run(signOutAccount); }}
        onCancel={() => setConfirmation(null)}
      />
      <ConfirmDialog
        visible={confirmation === 'leave'}
        variant="destructive"
        icon="exit-outline"
        title={t('sync.leaveTitle')}
        body={t('sync.leaveBody')}
        confirmLabel={t('sync.leaveHousehold')}
        cancelLabel={t('sync.cancel')}
        onConfirm={() => {
          setConfirmation(null);
          void run(() => leaveHousehold(householdId as string), t('sync.leftOk'));
        }}
        onCancel={() => setConfirmation(null)}
      />
      <ConfirmDialog
        visible={confirmation === 'delete'}
        variant="destructive"
        icon="trash-outline"
        title={t('sync.deleteTitle')}
        body={t('sync.deleteBody')}
        confirmLabel={t('sync.deleteHousehold')}
        cancelLabel={t('sync.cancel')}
        onConfirm={() => {
          setConfirmation(null);
          void run(() => deleteHousehold(householdId as string), t('sync.deletedOk'));
        }}
        onCancel={() => setConfirmation(null)}
      />
    </View>
  );
}

// The text of an unexpected error, as it is (shown when the state cannot be read)
function rawMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// Outcome of the last sync run on this device: shown so a failure can be read without the logs
function lastRunText(t: (key: string, options?: Record<string, unknown>) => string): string {
  const status = getLastSyncStatus();
  if (!status) return t('sync.lastNone');
  const time = new Date(status.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return status.ok ? t('sync.lastOk', { time }) : t('sync.lastError', { time, error: status.errors[0] });
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: cardRadius,
    padding: space.lg,
    marginBottom: space.xl,
  },
  hint: { fontSize: text.caption, color: colors.textSecondary, marginBottom: space.md, lineHeight: 18 },
  body: { fontSize: text.body, color: colors.text },
  label: { fontSize: text.caption, fontWeight: '700', color: colors.textSecondary, marginTop: space.xl, marginBottom: space.md },
  gap: { height: space.md },
  householdName: { fontSize: text.body, fontWeight: '800', color: colors.text, marginBottom: space.xs },
  code: { fontSize: text.body, fontWeight: '800', color: colors.text, marginTop: space.md, letterSpacing: 2 },
  message: { fontSize: text.caption, fontWeight: '700', color: colors.primaryText, marginBottom: space.md },
});
