/*
 * Smart sound system — short, professional feedback tones generated with the
 * Web Audio API (no audio files to ship, works fully offline).
 *
 * Profiles: success · error · warning · info · update
 * Volume and per-sound switches come from Settings → Notifications & Sounds:
 *   settings.notifications = { sound, volume (0-100, default 40),
 *                              sounds: { success, error, warning, info, update } }
 */
import { state } from './state.js'

export const SOUND_PROFILES = ['success', 'error', 'warning', 'info', 'update']

let ctx = null
let resumeHooked = false

function audio () {
  if (ctx) return ctx
  const C = window.AudioContext || window.webkitAudioContext
  if (!C) return null
  try { ctx = new C() } catch { ctx = null }
  if (ctx && ctx.state === 'suspended') { try { ctx.resume().catch(() => {}) } catch { /* needs a gesture */ } }
  return ctx
}

/** Resume the audio context on the first user gesture (Chromium autoplay rule). */
function hookResume () {
  if (resumeHooked) return
  resumeHooked = true
  const wake = () => {
    try { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}) } catch { /* ignore */ }
  }
  document.addEventListener('pointerdown', wake, true)
  document.addEventListener('keydown', wake, true)
}

function settingsN () {
  const s = state.boot && state.boot.settings && state.boot.settings.notifications
  return s || {}
}

/** One soft tone with a quick attack and an exponential release. */
function tone (ac, { freq, at = 0, dur = 0.12, type = 'sine', gain = 0.22, to = null }) {
  const t0 = ac.currentTime + at
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (to) { try { osc.frequency.exponentialRampToValueAtTime(to, t0 + dur) } catch { /* ignore */ } }
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(gain, t0 + 0.014)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g)
  g.connect(ac.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.03)
}

/* Each profile is a short phrase: [freq, start offset (s), duration (s), wave] */
const PHRASES = {
  // rising two-note chime — "done"
  success: [[660, 0, 0.1, 'sine'], [880, 0.085, 0.17, 'sine']],
  // low, muted two-note fall — "something failed"
  error: [[330, 0, 0.13, 'triangle'], [220, 0.12, 0.22, 'triangle']],
  // soft double knock — "pay attention"
  warning: [[494, 0, 0.1, 'sine'], [494, 0.16, 0.15, 'sine']],
  // single gentle blip — "for your information"
  info: [[587, 0, 0.1, 'sine']],
  // bright three-note arpeggio — "a new version is here"
  update: [[523, 0, 0.09, 'sine'], [659, 0.08, 0.09, 'sine'], [784, 0.16, 0.2, 'sine']],
}

/**
 * Play one sound profile. Honours the master sound switch and the per-sound
 * switches unless force is true ("Test sound" plays even while muted so the
 * volume can be checked). Returns true when a tone was actually started.
 */
export function playSound (profile = 'info', { force = false } = {}) {
  try {
    const name = PHRASES[profile] ? profile : 'info'
    const s = settingsN()
    if (!force) {
      if (s.sound === false) return false
      const map = s.sounds || {}
      if (map[name] === false) return false
    }
    const raw = s.volume
    const vol = raw === undefined || raw === null ? 40 : Math.max(0, Math.min(100, Number(raw) || 0))
    if (vol <= 0) return false
    const ac = audio()
    if (!ac) return false
    hookResume()
    if (ac.state === 'suspended') { try { ac.resume().catch(() => {}) } catch { /* ignore */ } }
    const level = (vol / 100) * 0.42
    for (const [freq, at, dur, wave] of PHRASES[name]) {
      tone(ac, { freq, at, dur, type: wave, gain: name === 'error' ? level * 0.85 : level })
    }
    return true
  } catch { return false }
}
