/**
 * Family sharing: invite (owner), approve, change or remove access, activity;
 * and "I have a code" / diaries I follow (caregiver). Read-only by design.
 */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Pill, Screen, SectionHeader } from '@/components/ui';
import { ScopePicker } from '@/components/ScopePicker';
import { useLang } from '@/i18n';
import {
  ApiError, acceptCareInvite, getCareNotices, approveShare, cancelCareInvite, createCareInvite, getCareAudit, getSharingStatus,
  leaveShare, listCareInvites, listFollowing, listOwnerShares, revokeShare, updateShareScopes,
  type CareAuditRow, type CareInvite, type CareNotice, type FollowedShare, type OwnerShare, type ShareScope,
} from '@/services/api';
import { LEGAL_VERSION } from '@/services/consentFlow';
import { LegalUrls } from '@/constants/legal';
import { formatInviteCode, hoursLeft, isCompleteCode, widensScopes } from '@/services/sharing';
import { formatDateTime } from '@/services/datetime';
import { friendlyError } from '@/services/errors';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, tapLight } from '@/services/haptics';

function apiCode(e: unknown): string | undefined {
  if (!(e instanceof ApiError)) return undefined;
  const d = e.detail as { code?: string; detail?: { code?: string } } | undefined;
  return d?.code ?? d?.detail?.code;
}

export default function SharingScreen() {
  const { t, lang } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string }>();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [hours, setHours] = useState(48);
  const [invites, setInvites] = useState<CareInvite[]>([]);
  const [shares, setShares] = useState<OwnerShare[]>([]);
  const [following, setFollowing] = useState<FollowedShare[]>([]);
  const [audit, setAudit] = useState<CareAuditRow[]>([]);
  const [notices, setNotices] = useState<CareNotice[]>([]);
  const [scopes, setScopes] = useState<ShareScope[]>(['adherence']);
  const [consent, setConsent] = useState(false);
  const [newInvite, setNewInvite] = useState<CareInvite | null>(null);
  const [code, setCode] = useState(typeof params.code === 'string' ? formatInviteCode(params.code) : '');
  const [editing, setEditing] = useState<{ id: number; scopes: ShareScope[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [followMsg, setFollowMsg] = useState<string | null>(null);

  const fromLink = typeof params.code === 'string' && params.code.length > 0;
  useEffect(() => {
    if (typeof params.code === 'string' && params.code) setCode(formatInviteCode(params.code));
  }, [params.code]);

  const load = useCallback(() => {
    getSharingStatus()
      .then((s) => {
        setEnabled(s.enabled);
        setHours(s.invite_hours);
        if (!s.enabled) return;
        listCareInvites().then(setInvites).catch(() => {});
        listOwnerShares().then(setShares).catch(() => {});
        listFollowing().then(setFollowing).catch(() => {});
        getCareAudit().then(setAudit).catch(() => {});
        getCareNotices().then(setNotices).catch(() => {});
      })
      .catch(() => setEnabled(false));
  }, []);
  useFocusEffect(load);

  const create = async () => {
    setError(null);
    if (!scopes.length) { setError(t('care.pickOne')); return; }
    if (!consent) { setError(t('care.consentNeeded')); return; }
    setBusy(true);
    try {
      const inv = await createCareInvite(scopes, LEGAL_VERSION);
      setNewInvite(inv);
      setConsent(false);
      notifySuccess();
      load();
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const shareCode = (inv: CareInvite) => {
    if (!inv.code) return;
    void Share.share({ message: t('care.shareMessage', { code: inv.code, hours: hoursLeft(inv.expires_at) }) });
  };

  const accept = async () => {
    setFollowMsg(null);
    setBusy(true);
    try {
      const s = await acceptCareInvite(code);
      setCode('');
      setFollowMsg(t('care.acceptedPending', { name: s.owner_name || t('care.unnamed') }));
      load();
    } catch (e) {
      const c = apiCode(e);
      setFollowMsg(c === 'invite_own' ? t('care.ownCode') : c === 'invite_invalid' ? t('care.invalidCode') : friendlyError(e, t, 'common.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const confirmRevoke = (s: OwnerShare) => {
    tapLight();
    Alert.alert(t('care.revokeConfirmTitle'), t('care.revokeConfirmBody', { name: s.caregiver_name || s.caregiver_email }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('care.revoke'), style: 'destructive', onPress: () => { void revokeShare(s.id).then(load).catch(() => {}); } },
    ]);
  };

  const saveScopes = async (s: OwnerShare, next: ShareScope[]) => {
    if (!next.length) { setError(t('care.pickOne')); return; }
    const run = (consentAccepted: boolean) =>
      updateShareScopes(s.id, next, consentAccepted).then(() => { setEditing(null); load(); }).catch((e) => setError(friendlyError(e, t, 'common.saveError')));
    if (widensScopes(s.scopes, next)) {
      Alert.alert(t('care.widenConfirmTitle'), t('care.widenConfirmBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('care.widenConfirmOk'), onPress: () => { void run(true); } },
      ]);
    } else {
      await run(false);
    }
  };

  const confirmLeave = (f: FollowedShare) => {
    tapLight();
    Alert.alert(t('care.leaveConfirmTitle'), t('care.leaveConfirmBody', { name: f.owner_name || t('care.unnamed') }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('care.leave'), style: 'destructive', onPress: () => { void leaveShare(f.id).then(load).catch(() => {}); } },
    ]);
  };

  if (enabled === false) {
    return (
      <Screen title={t('care.title')} onBack={() => router.back()}>
        <Text style={styles.body}>{t('care.disabled')}</Text>
      </Screen>
    );
  }

  const pending = shares.filter((s) => s.status === 'pending');
  const active = shares.filter((s) => s.status === 'active');
  const scopeLabel = (list: ShareScope[]) => list.map((s) => t(`care.scope_${s}`)).join(' · ');

  const followSection = (
    <>
        <SectionHeader title={t('care.followTitle')} />
        {notices.map((n, i) => (
          <Card key={`n${i}`} style={[styles.card, styles.notice]}>
            <Text style={styles.noticeText} accessibilityRole="alert">
              {t(`care.notice_${n.kind}${n.count === 1 ? '_one' : ''}`, { name: n.owner_name || t('care.unnamed'), count: n.count })}
            </Text>
          </Card>
        ))}
        <Card style={styles.card}>
          <Text style={styles.label}>{t('care.haveCode')}</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={(v) => setCode(formatInviteCode(v))}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder={t('care.codePlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            accessibilityLabel={t('care.haveCode')}
            maxLength={9}
          />
          {followMsg ? <Text style={styles.hint} accessibilityRole="alert">{followMsg}</Text> : null}
          <Button testID="share-accept" label={t('care.accept')} onPress={accept} loading={busy} disabled={!isCompleteCode(code)} />
        </Card>
        {following.map((f) => (
          <Card key={f.id} style={styles.card}>
            <Text style={styles.name}>{f.owner_name || t('care.unnamed')}</Text>
            <Text style={styles.sub}>{f.status === 'pending' ? t('care.waiting') : f.scopes.map((sc) => t(`care.scope_${sc}`)).join(' · ')}</Text>
            <View style={styles.row2}>
              <Button label={t('care.leave')} variant="secondary" onPress={() => confirmLeave(f)} style={styles.flex} />
              {f.status === 'active' ? (
                <Button label={t('care.view')} onPress={() => router.push({ pathname: '/care-view', params: { id: String(f.id) } } as unknown as Href)} style={styles.flex} />
              ) : null}
            </View>
          </Card>
        ))}
    </>
  );

  return (
    <Screen title={t('care.title')} onBack={() => router.back()}>
      <Text style={styles.body}>{t('care.intro')}</Text>

      {pending.length > 0 ? (
        <>
          <SectionHeader title={t('care.pendingTitle')} />
          <Text style={styles.hint}>{t('care.pendingHint')}</Text>
          {pending.map((s) => (
            <Card key={s.id} style={styles.card}>
              <Text style={styles.name}>{s.caregiver_name || t('care.unnamed')}</Text>
              <Text style={styles.sub}>{s.caregiver_email} · {scopeLabel(s.scopes)}</Text>
              <View style={styles.row2}>
                <Button label={t('care.decline')} variant="secondary" onPress={() => { void revokeShare(s.id).then(load); }} style={styles.flex} />
                <Button label={t('care.approve')} onPress={() => { void approveShare(s.id).then(() => { notifySuccess(); load(); }); }} style={styles.flex} />
              </View>
            </Card>
          ))}
        </>
      ) : null}

      {following.length > 0 || fromLink ? followSection : null}

      <SectionHeader title={t('care.peopleTitle')} />
      {active.length === 0 ? <Text style={styles.hint}>{t('care.none')}</Text> : null}
      {active.map((s) => (
        <Card key={s.id} style={styles.card}>
          <Text style={styles.name}>{s.caregiver_name || t('care.unnamed')}</Text>
          <Text style={styles.sub}>{s.caregiver_email}</Text>
          {editing?.id === s.id ? (
            <>
              <ScopePicker value={editing.scopes} onChange={(v) => setEditing({ id: s.id, scopes: v })} idPrefix={`edit-${s.id}`} />
              <View style={styles.row2}>
                <Button label={t('common.cancel')} variant="secondary" onPress={() => setEditing(null)} style={styles.flex} />
                <Button label={t('care.saveScopes')} onPress={() => { void saveScopes(s, editing.scopes); }} style={styles.flex} />
              </View>
            </>
          ) : (
            <>
              <View style={styles.pills}>{s.scopes.map((sc) => <Pill key={sc} label={t(`care.scope_${sc}`)} tone="brand" />)}</View>
              <View style={styles.row2}>
                <Button label={t('care.editScopes')} variant="secondary" onPress={() => setEditing({ id: s.id, scopes: s.scopes })} style={styles.flex} />
                <Button label={t('care.revoke')} variant="danger" onPress={() => confirmRevoke(s)} style={styles.flex} />
              </View>
            </>
          )}
        </Card>
      ))}

      <SectionHeader title={t('care.inviteTitle')} />
      {newInvite?.code ? (
        <Card style={[styles.card, styles.codeCard]}>
          <Text style={styles.label}>{t('care.codeTitle')}</Text>
          <Text testID="share-code" style={styles.code} selectable accessibilityLabel={newInvite.code.split('').join(' ')}>{newInvite.code}</Text>
          <Text style={styles.hint}>{t('care.codeHint', { hours: hoursLeft(newInvite.expires_at) })}</Text>
          <Button label={t('care.shareCode')} icon="share-outline" onPress={() => shareCode(newInvite)} />
          <Button label={t('care.another')} variant="ghost" onPress={() => setNewInvite(null)} />
        </Card>
      ) : (
        <Card style={styles.card}>
          <Text style={styles.label}>{t('care.howTitle')}</Text>
          {(['how1', 'how2', 'how3', 'how4'] as const).map((k, i) => (
            <Text key={k} style={styles.how}>{i + 1}. {t(`care.${k}`, { hours })}</Text>
          ))}
          <Text style={[styles.label, { marginTop: Spacing.md }]}>{t('care.scopeTitle')}</Text>
          <ScopePicker value={scopes} onChange={setScopes} />
          <Pressable
            testID={`share-consent-${consent ? 'on' : 'off'}`}
            onPress={() => { tapLight(); setConsent((c) => !c); }}
            style={styles.consentRow}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            accessibilityLabel={t('care.consent')}
          >
            <Ionicons name={consent ? 'checkbox' : 'square-outline'} size={24} color={consent ? Colors.primary : Colors.textTertiary} />
            <Text style={styles.consentText}>{t('care.consent')}</Text>
          </Pressable>
          <Pressable onPress={() => { void Linking.openURL(LegalUrls.shareConsent); }} accessibilityRole="link">
            <Text style={styles.link}>{t('care.readConsent')}</Text>
          </Pressable>
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
          <Button testID="share-create" label={t('care.createInvite')} onPress={create} loading={busy} disabled={!consent || !scopes.length} />
        </Card>
      )}


      {invites.length > 0 ? (
        <>
          <SectionHeader title={t('care.openInvites')} />
          {invites.map((inv) => (
            <Card key={inv.id} style={styles.card}>
              <Text style={styles.sub}>{scopeLabel(inv.scopes)} · {t('care.expiresIn', { hours: hoursLeft(inv.expires_at) })}</Text>
              <Button label={t('care.cancelInvite')} variant="ghost" onPress={() => { void cancelCareInvite(inv.id).then(() => { if (newInvite?.id === inv.id) setNewInvite(null); load(); }); }} />
            </Card>
          ))}
        </>
      ) : null}

      {following.length === 0 && !fromLink ? followSection : null}

      {audit.length > 0 ? (
        <>
          <SectionHeader title={t('care.activityTitle')} />
          <Card style={styles.card}>
            {audit.slice(0, 20).map((a) => (
              <View key={a.id} style={styles.auditRow}>
                <Text style={styles.auditText}>{t(`care.act_${a.action}`)}</Text>
                <Text style={styles.auditDate}>{formatDateTime(a.created_at, lang === 'en' ? 'en' : 'es')}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { ...Typography.body, color: Colors.textSecondary, marginBottom: Spacing.md },
  hint: { ...Typography.footnote, color: Colors.textSecondary, marginBottom: Spacing.sm },
  card: { gap: Spacing.sm, marginBottom: Spacing.md },
  codeCard: { borderWidth: 1, borderColor: Colors.primary },
  name: { ...Typography.headline },
  sub: { ...Typography.footnote, color: Colors.textSecondary },
  label: { ...Typography.subhead, fontWeight: '700' },
  how: { ...Typography.footnote, color: Colors.textSecondary },
  code: { fontSize: 34, fontWeight: '800', letterSpacing: 4, textAlign: 'center', color: Colors.text, marginVertical: Spacing.sm },
  row2: { flexDirection: 'row', gap: Spacing.sm },
  flex: { flex: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  consentRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start', marginTop: Spacing.md },
  consentText: { ...Typography.footnote, flex: 1, color: Colors.text },
  link: { ...Typography.footnote, color: Colors.primary, textDecorationLine: 'underline' },
  error: { ...Typography.footnote, color: Colors.danger },
  input: {
    minHeight: 52, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.md, fontSize: 22, letterSpacing: 3, textAlign: 'center', color: Colors.text,
  },
  notice: { borderWidth: 1, borderColor: Colors.warning },
  noticeText: { ...Typography.subhead },
  auditRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm, paddingVertical: 4 },
  auditText: { ...Typography.footnote, flex: 1 },
  auditDate: { ...Typography.caption, color: Colors.textSecondary },
});
