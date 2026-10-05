'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { sendEmailVerification } from 'firebase/auth';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
import { compressImage } from '@/lib/imageCompress';
import { emptySocioCard, validSocioFields, type SocioCardFields } from '@/lib/socioCard';
import { loadSocioDraft, saveSocioDraft, clearSocioDraft } from '@/lib/socioDraft';
import styles from './socio.module.css';
type Application = SocioCardFields & { status: 'pending' | 'approved' | 'rejected' | 'inactive'; reviewNote: string | null };
const dataUrl = (file: Blob) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('No se pudo abrir la foto.')); reader.readAsDataURL(file); });
export default function SocioPage() {
  const { user, isGuest, loading, signUpEmail, signInEmail, signInGoogle, logout } = useAuth();
  const { locale } = useI18n(), en = locale === 'en';
  const [step, setStep] = useState(1), [image, setImage] = useState(''), [fields, setFields] = useState(emptySocioCard);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [application, setApplication] = useState<Application | null>(null), [checking, setChecking] = useState(false), [verified, setVerified] = useState(false);
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [login, setLogin] = useState(false), [confirmed, setConfirmed] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null), sequence = useRef(0), heading = useRef<HTMLHeadingElement>(null);
  const realUser = !!user && !isGuest;
  useEffect(() => { const saved = loadSocioDraft(); if (saved) { setImage(saved.image); setFields(saved.fields); setStep(2); } }, []);
  useEffect(() => { if (image) saveSocioDraft({ image, fields, savedAt: Date.now() }); }, [image, fields]);
  useEffect(() => { if (step > 1) heading.current?.focus(); }, [step]);
  useEffect(() => {
    const current = ++sequence.current; setApplication(null); setVerified(!!user?.emailVerified && !isGuest); setError('');
    if (!user || isGuest || !user.emailVerified) { setChecking(false); return; }
    setChecking(true);
    void user.getIdToken(true).then(token => fetch('/api/members/application', { headers: { Authorization: `Bearer ${token}` } })).then(async res => {
      const data = await res.json(); if (!res.ok) throw new Error(data.error);
      if (sequence.current === current) setApplication(data.application);
    }).catch(e => { if (sequence.current === current) setError(e.message); }).finally(() => { if (sequence.current === current) setChecking(false); });
    return () => { sequence.current++; };
  }, [user?.uid, isGuest]); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(fn: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : en ? 'Please try again.' : 'Inténtalo de nuevo.'); } finally { setBusy(false); } }
  async function read(file: File) {
    await run(async () => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15_000_000) throw new Error(en ? 'Choose a JPG, PNG or WebP photo/screenshot under 15 MB.' : 'Elige una foto o captura JPG, PNG o WebP de menos de 15 MB.');
      const small = await compressImage(file, { maxDim: 1600, quality: .84, maxBytes: 580_000 });
      if (small.size > 600_000) throw new Error(en ? 'Try a cropped screenshot showing only your card.' : 'Prueba una captura recortada donde se vea solo el carnet.');
      const photo = await dataUrl(small); setImage(photo); setFields(emptySocioCard()); setConfirmed(false);
      const res = await fetch('/api/members/card-read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: photo }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (en ? 'Unable to read this photo.' : 'No pudimos leer esta foto.'));
      setFields(data.fields); setStep(2);
      if (!data.read || !validSocioFields(data.fields)) setNotice(en ? 'Check the photo and fill in anything we could not read.' : 'Revisa la foto y completa lo que no pudimos leer.');
    });
  }
  async function submit() {
    if (!user) return;
    await run(async () => {
      await user.reload(); setVerified(user.emailVerified);
      if (!user.emailVerified) throw new Error(en ? 'Verify your email, then return to this tab.' : 'Verifica tu correo y vuelve a esta pestaña.');
      const token = await user.getIdToken(true);
      const res = await fetch('/api/members/application', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ image, fields, confirmed }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error);
      setApplication({ ...fields, status: 'pending', reviewNote: null }); setImage(''); clearSocioDraft(); setPassword('');
    });
  }
  const done = application && application.status !== 'rejected';
  return <main className={styles.page}><div className={styles.shell}>
    <header className={styles.header}><Link href="/">NOT A CROISSANT</Link><span>SOCIO</span></header>
    <section className={styles.card} aria-busy={busy || checking}>
      <p className={styles.eyebrow}>{en ? 'YOUR CLUB. YOUR BENEFITS.' : 'TU CLUB. TUS BENEFICIOS.'}</p>
      {!done && <p className={styles.steps}>{en ? '1 Photo · 2 Details · 3 Account' : '1 Foto · 2 Datos · 3 Cuenta'} <span>{step}/3</span></p>}
      <h1 ref={heading} tabIndex={-1}>{done ? application.status === 'approved' ? (en ? 'You’re verified' : 'Ya estás verificado') : application.status === 'pending' ? (en ? 'We have your card' : 'Ya tenemos tu carnet') : (en ? 'Check your membership' : 'Revisa tu membresía') : step === 1 ? (en ? 'Start with your SOCIO card' : 'Empieza con tu carnet SOCIO') : step === 2 ? (en ? 'Your details, ready' : 'Tus datos, listos') : (en ? 'Save it to your account' : 'Guárdalo en tu cuenta')}</h1>
      {loading || checking ? <p role="status">{en ? 'Loading…' : 'Cargando…'}</p> : done ? <>
        <p><strong>{application.name}</strong><br />{application.club} · {application.memberCode}</p>
        <p>{application.status === 'approved' ? (en ? 'Shop with this account to use your group’s available benefits.' : 'Compra con esta cuenta para usar los beneficios disponibles para tu grupo.') : application.status === 'pending' ? (en ? 'Your membership is awaiting review. You can browse the shop now. Benefits become available after approval; they are not applied to earlier purchases.' : 'Tu membresía está pendiente de revisión. Puedes explorar la tienda mientras tanto. Los beneficios estarán disponibles después de aprobarla y no se aplican a compras anteriores.') : (en ? 'Your membership is inactive or expired. Contact us to review it.' : 'Tu membresía está inactiva o vencida. Escríbenos para revisarla.')}</p>
        <Link className={styles.primary} href="/app">{en ? 'Go to the shop' : 'Ir a la tienda'}</Link>
        {application.status === 'pending' && <button className={styles.secondary} disabled={busy} onClick={() => void run(async () => { const token = await user!.getIdToken(true); const res = await fetch('/api/members/application', { headers: { Authorization: `Bearer ${token}` } }); const data = await res.json(); if (!res.ok) throw new Error(data.error); setApplication(data.application); })}>{en ? 'Refresh status' : 'Actualizar estado'}</button>}
        <a href="mailto:hola@notacroissant.com">{en ? 'Need help?' : '¿Necesitas ayuda?'}</a>
      </> : <>
        {application?.status === 'rejected' && <p role="status" className={styles.note}>{application.reviewNote}</p>}
        {step === 1 && <>
          <p>{en ? 'Upload a photo or screenshot. We’ll read your name, club and member ID so you don’t have to type them.' : 'Sube una foto o captura. Leeremos tu nombre, club e ID para que no tengas que escribirlos.'}</p>
          <div className={styles.upload}><span aria-hidden="true" className={styles.cardIcon}>SOCIO<br /><small>ID</small></span><button className={styles.primary} disabled={busy} onClick={() => fileInput.current?.click()}>{busy ? (en ? 'Reading your card…' : 'Leyendo tu carnet…') : (en ? 'Upload my card' : 'Subir mi carnet')}</button><p>{en ? 'Show the full card, with clear text.' : 'Que se vea el carnet completo y el texto claro.'}</p></div>
          {image && !busy && <button className={styles.secondary} onClick={() => setStep(2)}>{en ? 'Fill in details manually' : 'Completar los datos manualmente'}</button>}
          <p className={styles.small}>{en ? 'Only your SOCIO membership card, not a government ID. The image is processed by Google Cloud Vision to suggest details. Uploading does not verify membership.' : 'Solo tu carnet de SOCIO, no un documento de identidad. Google Cloud Vision procesa la imagen para sugerir los datos. Subirla no verifica la membresía.'} <Link href="/privacy#socio">{en ? 'Privacy' : 'Privacidad'}</Link></p>
        </>}
        {step === 2 && <>
          <p>{en ? 'Check that these are your details. You can correct anything before continuing.' : 'Comprueba que estos son tus datos. Puedes corregir cualquier detalle antes de continuar.'}</p>
          {image && <details className={styles.preview}><summary>{en ? 'View uploaded card' : 'Ver el carnet que subiste'}</summary>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={image} alt={en ? 'Your SOCIO card' : 'Tu carnet SOCIO'} /></details>}
          <form className={styles.form} onSubmit={e => { e.preventDefault(); setConfirmed(true); setError(''); setStep(3); }}>
            {(['name', 'club', 'memberCode'] as const).map(key => <label key={key}>{key === 'name' ? (en ? 'Full name' : 'Nombre completo') : key === 'club' ? (en ? 'Club / team' : 'Club / equipo') : 'SOCIO ID'}<input className="field" required maxLength={key === 'memberCode' ? 40 : 100} autoComplete={key === 'name' ? 'name' : 'off'} value={fields[key]} onChange={e => { setFields({ ...fields, [key]: e.target.value }); setConfirmed(false); }} /></label>)}
            <button className={styles.primary} disabled={!validSocioFields(fields) || busy}>{en ? 'These are my details · Continue' : 'Estos son mis datos · Continuar'}</button>
          </form>
          <button className={styles.secondary} disabled={busy} onClick={() => { setStep(1); setError(''); }}>{en ? 'Use another photo' : 'Usar otra foto'}</button>
        </>}
        {step === 3 && <>
          {!realUser ? <>
            <p>{en ? 'Your card details are saved in this tab. Create an account or sign in to link your membership.' : 'Los datos del carnet están guardados en esta pestaña. Crea una cuenta o inicia sesión para vincular tu membresía.'}</p>
            <button className={styles.secondary} disabled={busy} onClick={() => void run(signInGoogle)}>{en ? 'Continue with Google' : 'Continuar con Google'}</button>
            <form className={styles.form} onSubmit={e => { e.preventDefault(); void run(async () => { try { await (login ? signInEmail(email, password) : signUpEmail(fields.name, email, password)); setPassword(''); } catch (err) { const code = String((err as { code?: string }).code || ''); throw new Error(code.includes('email-already-in-use') ? (en ? 'This email already has an account. Choose Sign in.' : 'Este correo ya tiene cuenta. Elige Iniciar sesión.') : code.includes('weak-password') ? (en ? 'Use a password of at least 6 characters.' : 'Usa una contraseña de al menos 6 caracteres.') : (en ? 'Unable to sign in. Check your email and password.' : 'No se pudo entrar. Revisa tu correo y contraseña.')); } }); }}>
              <label>{en ? 'Email' : 'Correo'}<input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
              <label>{en ? 'Password' : 'Contraseña'}<input className="field" type="password" autoComplete={login ? 'current-password' : 'new-password'} minLength={6} required value={password} onChange={e => setPassword(e.target.value)} /></label>
              <button className={styles.primary} disabled={busy}>{busy ? '…' : login ? (en ? 'Sign in' : 'Iniciar sesión') : (en ? 'Create my account' : 'Crear mi cuenta')}</button>
            </form><button className={styles.textButton} disabled={busy} onClick={() => setLogin(!login)}>{login ? (en ? 'Create an account instead' : 'Prefiero crear una cuenta') : (en ? 'I already have an account' : 'Ya tengo una cuenta')}</button>
          </> : <>
            <p className={styles.account}>{user.email}</p>
            {!verified && <><p>{en ? 'Open the verification email, then return to this tab. Your card is saved here.' : 'Abre el correo de verificación y vuelve a esta pestaña. Tu carnet sigue guardado aquí.'}</p><button className={styles.secondary} disabled={busy} onClick={() => void run(async () => { await sendEmailVerification(user, { url: window.location.origin + '/socio' }); setNotice(en ? 'Email sent. Check your inbox and spam folder.' : 'Correo enviado. Revisa tu bandeja de entrada y spam.'); })}>{en ? 'Send verification email' : 'Enviar correo de verificación'}</button></>}
            <p>{en ? 'We’ll review your card before enabling member benefits. You won’t need to upload it for each order.' : 'Revisaremos tu carnet antes de habilitar los beneficios. No tendrás que subirlo en cada pedido.'}</p>
            <button className={styles.primary} disabled={busy || !confirmed} onClick={() => void submit()}>{busy ? '…' : verified ? (en ? 'Submit my card' : 'Enviar mi carnet') : (en ? 'I verified my email · Submit card' : 'Ya verifiqué mi correo · Enviar carnet')}</button>
            <button className={styles.textButton} disabled={busy} onClick={() => void run(logout)}>{en ? 'Use another account' : 'Usar otra cuenta'}</button>
          </>}
          <button className={styles.textButton} disabled={busy} onClick={() => setStep(2)}>{en ? 'Back to my details' : 'Volver a mis datos'}</button>
        </>}
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label={en ? 'SOCIO card photo' : 'Foto del carnet SOCIO'} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void read(file); }} />
      </>}
      {error && <p role="alert" className={styles.error}>{error}</p>}{notice && <p role="status" className={styles.note}>{notice}</p>}
      {!done && <p className={styles.small}>{en ? 'The photo stays in this tab until you submit it. After submitting, only our administrators can review it; it is deleted after review or within 30 days plus the next daily cleanup.' : 'La foto queda en esta pestaña hasta enviarla. Después solo nuestros administradores pueden revisarla; se elimina al revisarla o a los 30 días, en la siguiente limpieza diaria.'}</p>}
    </section>
    <footer className={styles.footer}><Link href="/app">{en ? 'Visit the shop' : 'Visitar la tienda'}</Link><Link href="/privacy">{en ? 'Privacy' : 'Privacidad'}</Link><Link href="/terms">{en ? 'Terms' : 'Términos'}</Link></footer>
  </div></main>;
}
