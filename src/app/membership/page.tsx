'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { sendEmailVerification } from 'firebase/auth';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
const primary = { padding: "14px 18px", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" as const, fontWeight: 700, minHeight: 48 };
function Membership() {
  const params = useSearchParams(), { user, isGuest, loading, logout } = useAuth(), { locale } = useI18n();
  const en = locale === 'en', id = params.get('id') || '', token = params.get('token') || '';
  const next = `/membership?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`;
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [success, setSuccess] = useState('');
  async function activate() {
    if (!user) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await user.reload();
      if (!user.emailVerified) throw new Error(en ? 'Verify your account email first, then return here.' : 'Verifica primero el correo de tu cuenta y vuelve aquí.');
      const jwt = await user.getIdToken(true);
      const res = await fetch('/api/members/accept', { method: 'POST', headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, token }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error);
      setSuccess(`${data.partner}${data.team ? ` · ${data.team}` : ''}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo activar.'); } finally { setBusy(false); }
  }
  async function verify() {
    if (!user) return; setBusy(true); setError('');
    try { await sendEmailVerification(user, { url: window.location.origin + next }); setNotice(en ? 'Check your inbox and spam folder. After verifying, return here and activate your membership.' : 'Revisa tu bandeja de entrada y spam. Después de verificar el correo, vuelve aquí y activa tu membresía.'); }
    catch { setError(en ? 'Unable to send. Wait a moment and try again.' : 'No se pudo enviar. Espera un momento y vuelve a intentarlo.'); } finally { setBusy(false); }
  }
  return <main style={{ minHeight: '100dvh', padding: '40px 20px', display: 'grid', placeItems: 'center', background: 'var(--cream)' }}><section className="card" style={{ width: '100%', maxWidth: 540, padding: 28, display: 'grid', gap: 16 }}>
    <Link href="/">NOT A CROISSANT</Link><h1 style={{ margin: 0 }}>{en ? 'Activate your membership' : 'Activa tu membresía'}</h1>
    {loading ? <p>{en ? 'Loading…' : 'Cargando…'}</p> : !id || !token ? <p role="alert">{en ? 'Open the personal link in your invitation email.' : 'Abre el enlace personal del correo de invitación.'}</p> : success ? <><h2>{en ? 'Membership activated' : 'Membresía activada'}</h2><p>{success}</p><p>{en ? 'Use this account when shopping to access your group’s eligible coupons.' : 'Compra con esta cuenta para utilizar los cupones disponibles para tu grupo.'}</p><Link className="btn btn-primary" style={primary} href="/app">{en ? 'Go to the shop' : 'Ir a la tienda'}</Link></> : <>
      <p>{en ? 'Membership requires an account with the same verified email address that received this invitation.' : 'Para activar tu membresía necesitas una cuenta con el mismo correo que recibió la invitación y verificar su dirección.'}</p>
      {!user || isGuest ? <Link className="btn btn-primary" style={primary} href={`/login?next=${encodeURIComponent(next)}`}>{en ? 'Create account or sign in' : 'Crear cuenta o iniciar sesión'}</Link> : <>
        <p style={{ overflowWrap: 'anywhere' }}>{en ? 'Your account:' : 'Tu cuenta:'} <strong>{user.email}</strong></p>
        {!user.emailVerified && <button className="btn" disabled={busy} onClick={() => void verify()}>{en ? 'Send verification email' : 'Enviar correo de verificación'}</button>}
        <button className="btn btn-primary" style={primary} disabled={busy} onClick={() => void activate()}>{busy ? '…' : en ? 'My email is verified · Activate membership' : 'Ya verifiqué mi correo · Activar membresía'}</button>
        <button className="btn-link" disabled={busy} onClick={() => void logout().catch(() => setError(en ? 'Unable to sign out.' : 'No se pudo cerrar la sesión.'))}>{en ? 'Use another account' : 'Usar otra cuenta'}</button>
      </>}
    </>}
    {error && <p role="alert" style={{ color: 'var(--terracotta)' }}>{error}</p>}{notice && <p role="status">{notice}</p>}
  </section></main>;
}
export default function MembershipPage() { return <Suspense fallback={<p>Cargando…</p>}><Membership /></Suspense>; }
