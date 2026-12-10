import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, ApiError, saveSession } from '../api/client';
import { ActionButton, BrandMark, Card, Field, InlineMessage } from '../components/ui';
import { theme } from '../theme';
import type { AuthTokens, RegisterBody } from '../api/types';

type AuthMode = 'login' | 'register' | 'otp';
type OtpPurpose = 'register' | 'login';

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (tokens: AuthTokens) => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifierType, setIdentifierType] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [otpPurpose, setOtpPurpose] = useState<OtpPurpose>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const identifier = identifierType === 'email' ? email.trim() : phone.trim();

  const emailOnlyPasswordRequired = useMemo(() => Boolean(email.trim()) && !phone.trim(), [email, phone]);

  async function acceptTokens(tokens: AuthTokens) {
    await saveSession(tokens);
    onAuthenticated(tokens);
  }

  async function submitLogin() {
    setError('');
    setBusy(true);
    try {
      const tokens = await api.login({
        email: identifierType === 'email' ? identifier : null,
        phoneNumber: identifierType === 'phone' ? identifier : null,
        password,
      });
      await acceptTokens(tokens);
    } catch (e) { setError(messageFor(e)); } finally { setBusy(false); }
  }

  async function submitRegister() {
    setError('');
    setBusy(true);
    try {
      const body: RegisterBody = {
        username: username.trim(), displayName: displayName.trim(),
        email: email.trim() || null, phoneNumber: phone.trim() || null,
        password: password || null,
      };
      await api.register(body);
      setOtpPurpose('register');
      setMode('otp');
      setError('کد تایید برای روش ارتباطی ثبت‌شده ارسال شد.');
    } catch (e) { setError(messageFor(e)); } finally { setBusy(false); }
  }

  async function requestLoginCode() {
    setError('');
    setBusy(true);
    try {
      await api.requestOtp({
        email: identifierType === 'email' ? identifier : null,
        phoneNumber: identifierType === 'phone' ? identifier : null,
        purpose: 'login',
      });
      setOtpPurpose('login');
      setMode('otp');
      setError('کد یک‌بارمصرف ارسال شد.');
    } catch (e) { setError(messageFor(e)); } finally { setBusy(false); }
  }

  async function confirmCode() {
    setError('');
    setBusy(true);
    try {
      const tokens = await api.confirmOtp({
        email: email.trim() || null,
        phoneNumber: phone.trim() || null,
        code: code.trim(),
        purpose: otpPurpose,
      });
      await acceptTokens(tokens);
    } catch (e) { setError(messageFor(e)); } finally { setBusy(false); }
  }

  function changeMode(next: AuthMode) {
    setError(''); setMode(next); setCode('');
  }

  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}><BrandMark /><Text style={styles.wave}>⌁  ≈  ⌁</Text><Text style={styles.title}>{mode === 'register' ? 'به دنیای شنوک بپیوندید' : mode === 'otp' ? 'تایید هویت' : 'به شنوک خوش آمدید'}</Text><Text style={styles.subtitle}>پادکست‌ها و کتاب‌های صوتی برای لحظه‌های شنیدنی</Text></View>
      <Card style={styles.form}>
        {mode === 'register' ? <>
          <Field label="نام کاربری" value={username} onChangeText={setUsername} placeholder="نام کاربری" autoCapitalize="none" />
          <Field label="نام نمایشی" value={displayName} onChangeText={setDisplayName} placeholder="نامی که دیگران می‌بینند" />
          <Field label="ایمیل" value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address" rightToLeft={false} autoCapitalize="none" />
          <Field label="شماره موبایل" value={phone} onChangeText={setPhone} placeholder="09…" keyboardType="phone-pad" rightToLeft={false} />
          <Field label={`رمز عبور${emailOnlyPasswordRequired ? ' · الزامی' : ' · اختیاری برای موبایل'}`} value={password} onChangeText={setPassword} placeholder="حداقل ۸ کاراکتر" secureTextEntry />
          <Text style={styles.hint}>رمز باید شامل حرف بزرگ، حرف کوچک و عدد باشد. برای ثبت‌نام حداقل ایمیل یا موبایل را وارد کنید.</Text>
          <ActionButton label={busy ? 'در حال ثبت‌نام…' : 'ایجاد حساب کاربری'} onPress={submitRegister} disabled={busy} />
          <Text style={styles.switchText} onPress={() => changeMode('login')}>حساب دارید؟ <Text style={styles.link}>ورود</Text></Text>
        </> : mode === 'otp' ? <>
          <Text style={styles.formTitle}>کد تایید ۶ رقمی را وارد کنید</Text>
          <Text style={styles.hint}>کد برای {email.trim() || phone.trim() || 'روش ارتباطی ثبت‌شده'} ارسال شده است.</Text>
          <Field label="کد تایید" value={code} onChangeText={setCode} placeholder="------" keyboardType="number-pad" maxLength={6} rightToLeft={false} />
          <ActionButton label={busy ? 'در حال بررسی…' : 'تایید و ادامه'} onPress={confirmCode} disabled={busy || code.trim().length !== 6} />
          <Text style={styles.switchText} onPress={() => changeMode(otpPurpose === 'register' ? 'register' : 'login')}>بازگشت</Text>
        </> : <>
          <View style={styles.toggleRow}>
            <Text onPress={() => setIdentifierType('phone')} style={[styles.toggle, identifierType === 'phone' && styles.toggleActive]}>موبایل</Text>
            <Text onPress={() => setIdentifierType('email')} style={[styles.toggle, identifierType === 'email' && styles.toggleActive]}>ایمیل</Text>
          </View>
          <Field label={identifierType === 'email' ? 'ایمیل' : 'شماره موبایل'} value={identifierType === 'email' ? email : phone} onChangeText={identifierType === 'email' ? setEmail : setPhone} placeholder={identifierType === 'email' ? 'name@example.com' : '09…'} keyboardType={identifierType === 'email' ? 'email-address' : 'phone-pad'} rightToLeft={identifierType !== 'email'} />
          <Field label="رمز عبور" value={password} onChangeText={setPassword} placeholder="رمز عبور" secureTextEntry />
          <ActionButton label={busy ? 'در حال ورود…' : 'ورود به حساب'} onPress={submitLogin} disabled={busy || !identifier || !password} />
          <View style={styles.divider}><View style={styles.rule} /><Text style={styles.hint}>یا</Text><View style={styles.rule} /></View>
          <ActionButton label="ورود با کد یک‌بارمصرف" variant="secondary" onPress={requestLoginCode} disabled={busy || !identifier} />
          <Text style={styles.switchText} onPress={() => changeMode('register')}>حساب ندارید؟ <Text style={styles.link}>ثبت‌نام کنید</Text></Text>
        </>}
        {error ? <InlineMessage message={error} error={!error.includes('ارسال') && !error.includes('ثبت‌شده')} /> : null}
      </Card>
      <Text style={styles.legal}>با ادامه، شرایط استفاده از شنوک را می‌پذیرید.</Text>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    const fields = error.problem.errors;
    const fieldText = fields ? Object.values(fields).flat().join(' · ') : '';
    return fieldText || error.message || 'درخواست انجام نشد.';
  }
  return error instanceof Error ? error.message : 'ارتباط با سرور برقرار نشد.';
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 48, paddingBottom: 28, justifyContent: 'center' },
  header: { alignItems: 'center', marginBottom: 23 },
  wave: { color: theme.colors.coral, fontSize: 33, fontWeight: '800', marginTop: 20, marginBottom: 10 },
  title: { color: theme.colors.ink, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: theme.colors.muted, fontSize: 14, textAlign: 'center', marginTop: 7, lineHeight: 22 },
  form: { padding: 19 },
  formTitle: { color: theme.colors.ink, fontSize: 17, fontWeight: '800', textAlign: 'right', marginBottom: 8 },
  hint: { color: theme.colors.muted, fontSize: 12, lineHeight: 19, textAlign: 'right', marginBottom: 12 },
  toggleRow: { flexDirection: 'row-reverse', backgroundColor: theme.colors.surfaceSoft, borderRadius: 16, padding: 4, marginBottom: 16 },
  toggle: { flex: 1, textAlign: 'center', paddingVertical: 10, borderRadius: 13, color: theme.colors.muted, fontWeight: '700' },
  toggleActive: { backgroundColor: theme.colors.white, color: theme.colors.teal },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 12 },
  rule: { flex: 1, height: 1, backgroundColor: '#E9DFDC' },
  switchText: { color: theme.colors.muted, textAlign: 'center', fontSize: 14, marginTop: 17, fontWeight: '600' },
  link: { color: theme.colors.teal, fontWeight: '800' },
  legal: { color: theme.colors.muted, fontSize: 11, textAlign: 'center', marginTop: 18 },
});
