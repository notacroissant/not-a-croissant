"use client";
import { useEffect, useRef, useState } from "react";

/** Sound is deliberately unlocked by a tap, never advertised as working before it is. */
export function useKitchenDevice(alarm: boolean) {
  const audio = useRef<AudioContext | null>(null);
  const [sound, setSound] = useState(false), [deviceMessage, setDeviceMessage] = useState("");
  const [awake, setAwake] = useState(false), [wantAwake, setWantAwake] = useState(false);
  const wake = useRef<WakeLockSentinel | null>(null);
  function beep() {
    const ctx = audio.current;
    if (!ctx || ctx.state !== "running") return;
    for (const start of [0, 0.3]) {
      const oscillator = ctx.createOscillator(), gain = ctx.createGain();
      oscillator.connect(gain); gain.connect(ctx.destination); oscillator.frequency.value = 740;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + 0.22);
      oscillator.start(ctx.currentTime + start); oscillator.stop(ctx.currentTime + start + 0.23);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    }
  }
  async function toggleSound() {
    if (sound) { setSound(false); return; }
    try {
      audio.current ??= new AudioContext();
      audio.current.onstatechange = () => {
        if (audio.current?.state === "suspended") {
          setSound(false);
          setDeviceMessage("El navegador pausó el sonido. Toca Activar sonido para volver a recibir avisos.");
        }
      };
      await audio.current.resume();
      if (audio.current.state !== "running") throw new Error();
      setSound(true); setDeviceMessage(""); beep();
    } catch { setDeviceMessage("El navegador bloqueó el sonido. Comprueba el volumen y vuelve a activarlo."); }
  }
  useEffect(() => {
    if (!sound || !alarm) return;
    beep(); const timer = setInterval(beep, 20000);
    return () => clearInterval(timer);
  }, [sound, alarm]);
  useEffect(() => {
    if (!wantAwake) { void wake.current?.release(); wake.current = null; setAwake(false); return; }
    let active = true;
    async function acquire() {
      if (document.visibilityState !== "visible" || (wake.current && !wake.current.released)) return;
      try {
        if (!("wakeLock" in navigator)) throw new Error();
        const lock = await navigator.wakeLock.request("screen");
        if (!active) { await lock.release(); return; }
        wake.current = lock; setAwake(true);
        lock.addEventListener("release", () => { if (active) setAwake(false); });
      } catch { if (active) { setAwake(false); setDeviceMessage("La tablet no permite mantener la pantalla encendida. Revisa el ahorro de batería o el tiempo de apagado en Ajustes."); } }
    }
    void acquire(); document.addEventListener("visibilitychange", acquire);
    return () => { active = false; document.removeEventListener("visibilitychange", acquire); void wake.current?.release(); wake.current = null; };
  }, [wantAwake]);
  useEffect(() => () => { if (audio.current) { audio.current.onstatechange = null; void audio.current.close(); } }, []);
  async function fullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { setDeviceMessage("Puedes abrir el hub desde el acceso instalado para aprovechar la pantalla."); }
  }
  return { sound, toggleSound, awake, wantAwake, toggleAwake: () => setWantAwake(v => !v), fullscreen, deviceMessage, clearMessage: () => setDeviceMessage("") };
}
