import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Platform, ScrollView, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import type { Palette } from '../theme/palette';
import { AppTextField } from './ui/AppTextField';
import { Button } from './ui/Button';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { SectionTitle } from './ui/SectionTitle';
import { ListRow } from './ui/ListRow';
import { IconBadge } from './ui/IconBadge';
import { CircleButton } from './ui/CircleButton';
import { ModalHeader } from './ui/ModalHeader';
import { SheetModal } from './SheetModal';
import { cardRadius, space, text } from '../theme/tokens';
import {
  SyncError,
  SyncState,
  activateSync,
  claimHouseholdOwnership,
  createHousehold,
  createInviteCode,
  deactivateSync,
  deleteHousehold,
  getSyncState,
  getHouseholdMembers,
  joinHousehold,
  leaveHousehold,
  renameHousehold,
  removeHouseholdMember,
  transferHouseholdOwnership,
  type HouseholdMember,
  signInWithEmail,
  signOutAccount,
  signUpWithEmail,
} from '../services/syncAccount';
import { getDeferredDetails, getLastSyncStatus, syncNow, type DeferredItem } from '../services/syncEngine';
import { pickJsonText } from '../services/jsonFiles';
import { saveSupabaseConfig, testSupabaseConfig } from '../services/supabaseClient';

interface SyncAccountSectionProps {
  // Reload the state every time this turns true (the settings page opens)
  visible: boolean;
}

type Confirmation = 'signOut' | 'leave' | 'delete' | 'transfer' | 'remove' | null;

// Optional cloud sync, in three groups: the user's account, the household, and the sync of this device.
// Nothing here is needed to use the app offline.
export function SyncAccountSection({ visible }: SyncAccountSectionProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [state, setState] = useState<SyncState | null>(null);
  const householdId = state?.householdId;
  // Signed-out form: one action at a time, the link below switches between the two
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [manageHouseholdOpen, setManageHouseholdOpen] = useState(false);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState(false);
  const [manageMessage, setManageMessage] = useState('');
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [selectedMember, setSelectedMember] = useState<HouseholdMember | null>(null);
  const [deferredList, setDeferredList] = useState<DeferredItem[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [activationBusy, setActivationBusy] = useState(false);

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

  const handleActivateSync = async () => {
    setActivationBusy(true);
    try {
      await run(async () => {
        await activateSync();
        await syncNow('sync_settings');
      }, t('sync.activatedOk'));
    } finally {
      setActivationBusy(false);
    }
  };

  const loadMembers = async (id: string) => {
    setMembersLoading(true);
    try {
      setMembers(await getHouseholdMembers(id));
      setMembersError(false);
    } catch (e) {
      setMembersError(true);
      const code = e instanceof SyncError ? e.code : 'generic';
      setManageMessage(t(`sync.errors.${code}`, { defaultValue: t('sync.errors.generic') }));
    } finally {
      setMembersLoading(false);
    }
  };

  const openHouseholdManager = () => {
    if (!householdId) return;
    setManageMessage('');
    setRenameOpen(false);
    setManageHouseholdOpen(true);
    setMembersLoading(true);
    setMembersError(false);
    void getSyncState()
      .then(async updated => {
        setState(updated);
        if (!updated.householdId) {
          setMembers([]);
          setManageHouseholdOpen(false);
          return;
        }
        setRenameDraft(updated.householdName ?? '');
        setMembers(await getHouseholdMembers(updated.householdId));
        setMembersError(false);
      })
      .catch(e => {
        setMembersError(true);
        const code = e instanceof SyncError ? e.code : 'generic';
        setManageMessage(t(`sync.errors.${code}`, { defaultValue: t('sync.errors.generic') }));
      })
      .finally(() => setMembersLoading(false));
  };

  const runManagement = async (action: () => Promise<unknown>, okMessage: string, returnToManager = false): Promise<boolean> => {
    setBusy(true);
    setManageMessage('');
    try {
      await action();
      setManageMessage(okMessage);
      const updated = await getSyncState();
      setState(updated);
      if (updated.householdId) {
        await loadMembers(updated.householdId);
        if (returnToManager) setManageHouseholdOpen(true);
      }
      else {
        setMembers([]);
        setManageHouseholdOpen(false);
      }
      return true;
    } catch (e) {
      const code = e instanceof SyncError ? e.code : 'generic';
      setManageMessage(t(`sync.errors.${code}`, { defaultValue: t('sync.errors.generic') }));
      if (returnToManager) {
        setManageHouseholdOpen(true);
        if (householdId) void loadMembers(householdId);
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  const copyInviteCode = async () => {
    if (!inviteCode) return;
    try {
      const copied = await Clipboard.setStringAsync(inviteCode);
      setInviteCopied(copied);
    } catch {
      setInviteCopied(false);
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
  const handleImportConfig = async () => {
    setBusy(true);
    setMessage('');
    try {
      const raw = await pickJsonText();
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, any>;
      const backupConfig = typeof parsed.format === 'string' && parsed.format.endsWith('/backup')
        ? parsed.data?.settings?.supabaseConfig
        : null;
      const url = backupConfig?.url ?? parsed.EXPO_PUBLIC_SUPABASE_URL ?? parsed.supabaseUrl ?? parsed.url;
      const key = backupConfig?.key ?? parsed.EXPO_PUBLIC_SUPABASE_KEY ?? parsed.supabaseKey ?? parsed.key ?? parsed.anonKey;
      if (typeof url !== 'string' || !url.trim() || typeof key !== 'string' || !key.trim()) {
        setMessage(t('sync.importConfigInvalid'));
        return;
      }
      const ok = await testSupabaseConfig(url, key);
      if (!ok) {
        setMessage(t('sync.importConfigUnreachable'));
        return;
      }
      await saveSupabaseConfig(url, key);
      setMessage(t('sync.importConfigSuccess'));
      await refresh();
    } catch {
      setMessage(t('sync.importConfigInvalid'));
    } finally {
      setBusy(false);
    }
  };

  if (!state.configured) {
    return (
      <View style={styles.card}>
        <Text style={styles.hint}>{t('sync.notConfigured')}</Text>
        <Button label={t('sync.importConfig')} variant="secondary" disabled={busy} onPress={handleImportConfig} />
        {!!message && <Text style={styles.message}>{message}</Text>}
      </View>
    );
  }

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
  const deferredDetailsVisible = (deferredList?.length ?? 0) > 0;
  const ownerlessHousehold = hasHousehold && state.role === 'member' && !membersLoading && !membersError && !members.some(member => member.role === 'owner');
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
          variant="danger"
          size="L"
          disabled={busy}
          onPress={() => setConfirmation('signOut')}
        />
      </View>

      <SectionTitle title={t('sync.householdSection')} subtitle={t('sync.householdSectionDesc')} />
      <View style={hasHousehold ? styles.householdGroup : undefined}>
        {!hasHousehold && (
          <View style={styles.card}>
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
          </View>
        )}

        {hasHousehold && (
          <>
            <ListRow
              title={state.householdName ?? ''}
              subtitle={t(state.role === 'owner' ? 'sync.roleOwner' : 'sync.roleMember')}
              leading={<IconBadge icon="happy-outline" />}
              trailing={<Ionicons name="chevron-forward" size={20} color={colors.textMuted} />}
              onPress={openHouseholdManager}
              accessibilityLabel={t('sync.manageHousehold')}
            />
            <View style={styles.card}>
              <Button
                label={t('sync.createInvite')}
                variant="secondary"
                size="L"
                disabled={busy}
                onPress={() => run(async () => {
                  setInviteCode(await createInviteCode(householdId as string));
                  setInviteCopied(false);
                })}
              />
              {!!inviteCode && (
                <View style={styles.inviteDetails}>
                  <Text style={styles.hint}>{t('sync.inviteHint')}</Text>
                  <Pressable
                    style={({ pressed }) => [styles.codeButton, pressed && styles.codePressed]}
                    onPress={() => { void copyInviteCode(); }}
                    accessibilityRole="button"
                    accessibilityLabel={t('sync.copyInviteCode')}
                  >
                    <Text style={styles.code}>{inviteCode}</Text>
                  </Pressable>
                  {inviteCopied && <Text style={styles.inviteCopied}>{t('sync.inviteCopied')}</Text>}
                </View>
              )}
            </View>
          </>
        )}
      </View>

      <SheetModal visible={manageHouseholdOpen} onClose={() => setManageHouseholdOpen(false)} fullScreen>
        <View style={styles.managePage}>
          <ModalHeader title={t('sync.manageHouseholdTitle')} onClose={() => setManageHouseholdOpen(false)} closeLabel={t('common.close')} />
          <ScrollView contentContainerStyle={styles.manageContent} keyboardShouldPersistTaps="handled">
            <ListRow
              title={state.householdName ?? ''}
              subtitle={t(state.role === 'owner' ? 'sync.roleOwner' : 'sync.roleMember')}
              leading={<IconBadge icon="happy-outline" />}
              variant="card"
            />

            {state.role === 'owner' && (
              <View style={styles.manageSection}>
                <SectionTitle title={t('sync.householdNameLabel')} />
                {!renameOpen ? (
                  <Button
                    label={t('sync.renameHousehold')}
                    size="L"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => { setRenameDraft(state.householdName ?? ''); setRenameOpen(true); }}
                  />
                ) : (
                  <View style={styles.card}>
                    <AppTextField value={renameDraft} onChangeText={setRenameDraft} placeholder={t('sync.renameHouseholdPlaceholder')} />
                    <View style={styles.gap} />
                    <Button
                      label={t('sync.saveHouseholdName')}
                      disabled={busy || !renameDraft.trim() || renameDraft.trim().length > 80 || renameDraft.trim() === state.householdName}
                      onPress={() => void runManagement(
                        () => renameHousehold(householdId as string, renameDraft),
                        t('sync.householdRenamed'),
                      ).then(succeeded => { if (succeeded) setRenameOpen(false); })}
                    />
                    <Button label={t('common.cancel')} variant="ghost" disabled={busy} onPress={() => setRenameOpen(false)} />
                  </View>
                )}
              </View>
            )}

            <View style={styles.manageSection}>
              <SectionTitle title={t('sync.otherMembers')} />
              {!!manageMessage && <Text style={styles.message}>{manageMessage}</Text>}
              {ownerlessHousehold && (
                <View style={styles.card}>
                  <Text style={styles.hint}>{t('sync.ownerMissingHint')}</Text>
                  <Button
                    label={busy ? t('sync.claimingOwnership') : t('sync.claimOwnership')}
                    icon="ribbon-outline"
                    disabled={busy}
                    onPress={() => {
                      if (!householdId) return;
                      void runManagement(
                        () => claimHouseholdOwnership(householdId),
                        t('sync.ownershipClaimed'),
                        true,
                      );
                    }}
                  />
                </View>
              )}
              {membersLoading ? (
                <Text style={styles.hint}>{t('sync.loading')}</Text>
              ) : membersError ? (
                <Button
                  label={t('sync.retry')}
                  variant="secondary"
                  disabled={busy}
                  onPress={() => { if (householdId) void loadMembers(householdId); }}
                />
              ) : members.length === 0 ? (
                <View style={styles.card}><Text style={styles.hint}>{t('sync.noOtherMembers')}</Text></View>
              ) : members.map(member => (
                <View key={member.userId} style={styles.memberCard}>
                  <View style={styles.memberText}>
                    <Text style={styles.memberEmail}>{member.email || t('sync.unknownMember')}</Text>
                    <Text style={styles.hint}>{t(member.role === 'owner' ? 'sync.memberRoleOwner' : 'sync.memberRoleMember')}</Text>
                  </View>
                  {state.role === 'owner' && member.role === 'member' && (
                    <View style={styles.memberActions}>
                      <CircleButton
                        icon="ribbon-outline"
                        accessibilityLabel={t('sync.transferOwnership')}
                        disabled={busy}
                        onPress={() => { setSelectedMember(member); setManageHouseholdOpen(false); setConfirmation('transfer'); }}
                      />
                      <CircleButton
                        icon="trash-outline"
                        variant="danger"
                        accessibilityLabel={t('sync.removeMember')}
                        disabled={busy}
                        onPress={() => { setSelectedMember(member); setManageHouseholdOpen(false); setConfirmation('remove'); }}
                      />
                    </View>
                  )}
                </View>
              ))}
            </View>

            <View style={styles.manageSection}>
              <Button
                label={t('sync.leaveHousehold')}
                icon="exit-outline"
                size="L"
                variant="secondary"
                disabled={busy}
                onPress={() => { setManageHouseholdOpen(false); setConfirmation('leave'); }}
              />
              {state.role === 'owner' && (
                <Button
                  label={t('sync.deleteHousehold')}
                  icon="trash-outline"
                  size="L"
                  variant="danger"
                  disabled={busy}
                  onPress={() => { setManageHouseholdOpen(false); setConfirmation('delete'); }}
                />
              )}
            </View>
          </ScrollView>
        </View>
      </SheetModal>

      {hasHousehold && (
        <>
          <SectionTitle title={t('sync.syncSection')} subtitle={t('sync.syncSectionDesc')} />
          <View style={styles.card}>
            <Text style={styles.body}>{t(state.enabled ? 'sync.syncOn' : 'sync.syncOff')}</Text>
            {state.enabled && <Text style={styles.hint}>{lastRunText(t)}</Text>}
            {state.enabled && state.deferred > 0 && <Text style={styles.hint}>{t('sync.deferred', { count: state.deferred })}</Text>}
            <View style={styles.gap} />
            {state.enabled ? (
              <Button label={t('sync.deactivate')} size="L" variant="danger" disabled={busy} onPress={() => run(deactivateSync)} />
            ) : (
              <>
                <Text style={styles.hint}>{t('sync.readyHint')}</Text>
                <Button
                  label={t(activationBusy ? 'sync.activating' : 'sync.activate')}
                  size="L"
                  disabled={busy}
                  loading={activationBusy}
                  onPress={() => { void handleActivateSync(); }}
                />
              </>
            )}
            {state.enabled && state.deferred > 0 && (
              <View style={styles.deferredSection}>
                <Button
                  label={t(deferredDetailsVisible ? 'sync.hideDeferred' : 'sync.showDeferred')}
                  variant="secondary"
                  disabled={busy}
                  onPress={() => {
                    if (deferredDetailsVisible) {
                      setDeferredList(null);
                      return;
                    }
                    void getDeferredDetails().then(setDeferredList).catch(() => setDeferredList([]));
                  }}
                />
                {deferredDetailsVisible && deferredList && (
                  <View style={styles.deferredDetails}>
                    {deferredList.map(item => (
                      <Text key={`${item.entity}:${item.rowId}`} style={styles.deferredDetail}>
                        {`${item.label}: ${item.missing.length ? 'manca ' + item.missing.join(', ') : 'in attesa di un altro passaggio'}`}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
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
          void runManagement(() => leaveHousehold(householdId as string), t('sync.leftOk'), true);
        }}
        onCancel={() => { setConfirmation(null); openHouseholdManager(); }}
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
          void runManagement(() => deleteHousehold(householdId as string), t('sync.deletedOk'), true);
        }}
        onCancel={() => { setConfirmation(null); openHouseholdManager(); }}
      />
      <ConfirmDialog
        visible={confirmation === 'transfer' && !!selectedMember}
        icon="ribbon-outline"
        title={t('sync.transferOwnershipTitle')}
        body={t('sync.transferOwnershipBody', { email: selectedMember?.email || t('sync.unknownMember') })}
        confirmLabel={t('sync.transferOwnership')}
        cancelLabel={t('sync.cancel')}
        onConfirm={() => {
          const member = selectedMember;
          setConfirmation(null);
          setSelectedMember(null);
          if (!member || !householdId) return;
          void runManagement(
            () => transferHouseholdOwnership(householdId, member.userId),
            t('sync.ownershipTransferred'),
            true,
          );
        }}
        onCancel={() => { setConfirmation(null); setSelectedMember(null); openHouseholdManager(); }}
      />
      <ConfirmDialog
        visible={confirmation === 'remove' && !!selectedMember}
        variant="destructive"
        icon="trash-outline"
        title={t('sync.removeMemberTitle')}
        body={t('sync.removeMemberBody', { email: selectedMember?.email || t('sync.unknownMember') })}
        confirmLabel={t('sync.removeMember')}
        cancelLabel={t('sync.cancel')}
        onConfirm={() => {
          const member = selectedMember;
          setConfirmation(null);
          setSelectedMember(null);
          if (!member || !householdId) return;
          void runManagement(
            () => removeHouseholdMember(householdId, member.userId),
            t('sync.memberRemoved'),
            true,
          );
        }}
        onCancel={() => { setConfirmation(null); setSelectedMember(null); openHouseholdManager(); }}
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
  householdGroup: { gap: space.xl, marginBottom: space.xl },
  inviteDetails: { marginTop: space.xl },
  codeButton: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: space.xs },
  codePressed: { opacity: 0.7 },
  code: { width: '100%', fontSize: text.heading, fontWeight: '800', color: colors.text, textAlign: 'center', letterSpacing: 3 },
  inviteCopied: { fontSize: text.caption, color: colors.primaryText, textAlign: 'center', marginTop: space.xs },
  deferredSection: { marginTop: space.lg, gap: space.md },
  deferredDetails: { gap: space.sm, paddingHorizontal: space.sm },
  deferredDetail: { fontSize: text.caption, color: colors.textSecondary, lineHeight: 18 },
  message: { fontSize: text.caption, fontWeight: '700', color: colors.primaryText, marginTop: space.md, marginBottom: space.md },
  managePage: { flex: 1, backgroundColor: colors.background },
  manageContent: { padding: space.xxxl, paddingTop: space.md, gap: space.xl, paddingBottom: space.huge },
  manageSection: { gap: space.md },
  memberCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth,
    borderRadius: cardRadius, padding: space.lg,
  },
  memberText: { flex: 1, gap: space.xs },
  memberEmail: { fontSize: text.body, fontWeight: '700', color: colors.text },
  memberActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
