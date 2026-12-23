/*
 * AI Assistant — chat with a real provider (OpenAI, Anthropic, Gemini,
 * OpenRouter or any OpenAI-compatible endpoint) that receives the live
 * system state of this PC, plus a local diagnostic scan that needs no key.
 */
import { call } from '../bridge.js'
import { state, svc } from '../state.js'
import { toast } from '../toast.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, messageBox } from '../dialogs.js'
import { guard, fail, navigate } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy } from '../ui-kit.js'

let root = null
let cfg = null
let messages = []       // { role: 'user'|'assistant'|'error', content }
let sending = false
let scanResult = null
let scanning = false

const SUGGESTIONS = [
  'Check my services and tell me if something is wrong.',
  'Why would my Laravel site show a 500 error here?',
  'How do I enable HTTPS for a new site?',
  'Diagnose a MySQL connection error.',
]

function chatHtml () {
  if (!messages.length) {
    return `<div class="empty" style="margin:auto 0">
      <div class="e-ico">${icon('ai')}</div>
      <b>Ask the AI Developer Assistant</b>
      Every message is sent together with the live state of this PC — services, runtimes, sites, ports, hosts entries and the last log lines — so the answers fit your actual setup.
    </div>`
  }
  return messages.map((m) => {
    if (m.role === 'error') return `<div class="chat-msg err"><span class="m-who">Error</span>${esc(m.content)}</div>`
    if (m.role === 'user') return `<div class="chat-msg user"><span class="m-who">You</span>${esc(m.content)}</div>`
    return `<div class="chat-msg ai"><span class="m-who">AI Assistant</span>${esc(m.content)}</div>`
  }).join('') + (sending ? '<div class="chat-typing"><span class="spin"></span> Thinking…</div>' : '')
}

function scanHtml () {
  if (scanning && !scanResult) return emptyBox('refresh', 'Scanning this PC…', '')
  if (!scanResult) return emptyBox('shield', 'No scan yet', 'Runs the same live checks as Security Center: services, port conflicts, hosts entries, HTTPS, phpMyAdmin and disk space.')
  const checks = scanResult.checks || []
  const findings = checks.filter((c) => c.level === 'bad' || c.level === 'warn')
  const okCount = checks.length - findings.length
  return `<div class="stack" style="gap:8px">
    <div class="row wrap" style="gap:6px">
      ${findings.length ? pill(`${findings.length} to look at`, 'warn') : pill('Nothing needs attention', 'ok')}
      <span class="muted" style="font-size:13px">${okCount} of ${checks.length} checks passed</span>
    </div>
    ${findings.length
      ? findings.map((c) => `<div class="note ${c.level === 'bad' ? 'bad' : 'warn'}" style="flex-direction:column;gap:5px">
          <div class="row" style="gap:6px;align-items:flex-start"><span class="ico">${icon(c.level === 'bad' ? 'error' : 'warn')}</span><div class="grow"><b>${esc(c.title)}</b> — ${esc(c.detail || '')}</div></div>
          <div class="row" style="gap:6px;padding-left:24px"><button type="button" class="btn sm" data-act="askAbout" data-idx="${esc(checks.indexOf(c))}">${icon('ai')}<span>Ask AI to explain &amp; fix</span></button><button type="button" class="btn sm" data-act="goFix" data-fix="${esc(c.fix || '')}" ${c.fix ? '' : 'disabled'}>${icon('tools')}<span>Open the fix</span></button></div>
        </div>`).join('')
      : `<div class="note ok"><span class="ico">${icon('check')}</span><div class="grow">All checks passed — services, ports, hosts entries and certificates look healthy.</div></div>`}
    ${findings.length ? '' : `<div class="row wrap" style="gap:6px"><button type="button" class="btn sm" data-act="askAbout" data-idx="-1">${icon('ai')}<span>Ask AI for a health review</span></button></div>`}
  </div>`
}

function providerBody () {
  if (!cfg) return emptyBox('refresh', 'Reading provider settings…', '')
  const d = (cfg.defaults && cfg.defaults[cfg.provider]) || { label: cfg.provider, model: '', baseUrl: '' }
  const custom = cfg.provider === 'custom'
  return `<div class="field-row">
      <label class="field-label" for="ai-prov">Provider</label>
      <select class="field sm" id="ai-prov">${Object.entries(cfg.defaults || {}).map(([id, p]) => `<option value="${esc(id)}"${id === cfg.provider ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
    </div>
    <div class="field-row">
      <label class="field-label" for="ai-key">API key ${cfg.hasKey ? `<span class="tag green">saved ••••${esc(cfg.keyTail || '')}</span>` : '<span class="tag">not set</span>'}</label>
      <input class="field sm" id="ai-key" type="password" placeholder="${cfg.hasKey ? 'Leave blank to keep the saved key' : 'Paste the provider API key'}" autocomplete="off" spellcheck="false">
      <span class="field-hint">Stored locally in usr/ai.json on this PC and sent only to the provider you choose.</span>
    </div>
    <div class="field-row">
      <label class="field-label" for="ai-model">Model</label>
      <input class="field sm" id="ai-model" value="${esc(cfg.model || '')}" placeholder="${esc(d.model || 'model name')}" spellcheck="false" autocomplete="off">
      <span class="field-hint">Empty = provider default (${esc(d.model || '—')}).</span>
    </div>
    <div class="field-row">
      <label class="field-label" for="ai-base">API base URL ${custom ? '<span class="tag">required</span>' : '<span class="muted">(optional)</span>'}</label>
      <input class="field sm" id="ai-base" value="${esc(cfg.baseUrl || '')}" placeholder="${esc(d.baseUrl || 'https://…/v1')}" spellcheck="false" autocomplete="off">
    </div>
    <div class="field-row">
      <label class="field-label" for="ai-temp">Temperature (${esc(String(cfg.temperature))})</label>
      <input type="range" id="ai-temp" min="0" max="1" step="0.1" value="${esc(String(cfg.temperature))}" style="width:100%;accent-color:#245aa5">
    </div>
    <div class="row wrap" style="gap:6px;margin-top:2px">
      <button type="button" class="btn sm primary" data-act="saveProvider">${icon('save')}<span>Save provider</span></button>
      ${cfg.hasKey ? `<button type="button" class="btn sm danger-outline" data-act="clearKey">${icon('trash')}<span>Forget key</span></button>` : ''}
      <button type="button" class="btn sm" data-act="testKey" ${cfg.hasKey ? '' : 'disabled'}>${icon('play')}<span>Test</span></button>
    </div>`
}

function render () {
  if (!root || !root.isConnected) return
  root.innerHTML = `
    ${pageTop({
      ico: 'ai',
      title: 'AI Assistant',
      sub: 'An AI developer assistant that can see the live state of this PC — services, runtimes, sites, ports and logs — plus a local diagnostic scan that works without any API key.',
      actions: `${btn('Provider settings', { act: 'focusProv', ico: 'key' })}${btn('New chat', { act: 'clearChat', ico: 'trash' })}`,
    })}
    <div class="ai-wrap">
      <section class="card">
        <header class="panel-head"><span class="h-ico">${icon('ai')}</span><span class="h-title">Chat</span><div class="h-right">${cfg && cfg.hasKey ? pill(`${(cfg.defaults && cfg.defaults[cfg.provider] || {}).label || cfg.provider}`, 'ok') : pill('No provider key', 'warn')}</div></header>
        <div class="card-body flush">
          <div class="chat-log" id="chat-log">${chatHtml()}</div>
          <div class="chat-sug">${SUGGESTIONS.map((s, i) => `<button type="button" class="qc" data-act="suggest" data-idx="${i}" style="height:25px;font-size:12.5px;padding:0 9px">${esc(s)}</button>`).join('')}</div>
          <div class="chat-input-row">
            <textarea class="field" id="ai-input" placeholder="Ask about your setup, an error message, or how to configure something…" spellcheck="false"></textarea>
            <button type="button" class="btn primary" data-act="send" id="ai-send" ${sending ? 'disabled' : ''}>${icon('play')}<span>Send</span></button>
          </div>
        </div>
      </section>
      <div class="stack">
        <section class="card" id="ai-provider">
          <header class="panel-head"><span class="h-ico">${icon('key')}</span><span class="h-title">Provider settings</span></header>
          <div class="card-body">${providerBody()}</div>
        </section>
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('shield')}</span><span class="h-title">Local system scan</span><div class="h-right"><button type="button" class="h-link" data-act="scan">${icon('refresh')}Scan now</button></div></header>
          <div class="card-body">${scanHtml()}</div>
        </section>
      </div>
    </div>`
  root.dataset.page = 'ai'
  const log = root.querySelector('#chat-log')
  if (log) log.scrollTop = log.scrollHeight
}

async function loadCfg () {
  try { cfg = await call('ai.get') } catch { cfg = { provider: 'openai', model: '', baseUrl: '', temperature: 0.2, hasKey: false, defaults: {} } }
  render()
}

async function runScan () {
  scanning = true
  render()
  try { scanResult = await call('security.audit') } catch (err) { scanResult = null; fail(err) }
  scanning = false
  render()
}

async function send (text) {
  const content = String(text || '').trim()
  if (!content || sending) return
  if (!cfg || !cfg.hasKey) {
    messages.push({ role: 'error', content: 'No AI provider key yet. In “Provider settings” pick a provider, paste an API key and press Save provider — or install a key later and use the Local system scan meanwhile.' })
    render()
    return
  }
  messages.push({ role: 'user', content })
  sending = true
  render()
  try {
    const payload = messages.filter((m) => m.role === 'user' || m.role === 'assistant').map((m) => ({ role: m.role, content: m.content }))
    const res = await call('ai.chat', { messages: payload })
    messages.push({ role: 'assistant', content: res.reply || '' })
  } catch (err) {
    messages.push({ role: 'error', content: (err && err.message) || String(err) })
  }
  sending = false
  render()
}

function readProviderForm () {
  return {
    provider: root.querySelector('#ai-prov').value,
    apiKey: root.querySelector('#ai-key').value,
    model: root.querySelector('#ai-model').value,
    baseUrl: root.querySelector('#ai-base').value,
    temperature: root.querySelector('#ai-temp').value,
  }
}

export function mountAI (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()
  loadCfg()
  if (!scanResult) runScan()

  const unwire = wire(root, {
    focusProv: () => { const c = root.querySelector('#ai-provider'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); const k = root.querySelector('#ai-key'); if (k) k.focus() },
    clearChat: () => { if (sending) return; messages = []; render() },
    send: () => { const ta = root.querySelector('#ai-input'); if (ta && ta.value.trim()) { const v = ta.value; ta.value = ''; send(v) } },
    suggest: (t) => { const s = SUGGESTIONS[Number(t.dataset.idx)]; if (s) send(s) },
    saveProvider: (t) => withBusy(t, async () => {
      const f = readProviderForm()
      try {
        cfg = await call('ai.set', { provider: f.provider, apiKey: f.apiKey || undefined, model: f.model, baseUrl: f.baseUrl, temperature: Number(f.temperature) })
        toast('AI provider saved', 'ok')
        render()
      } catch (err) { fail(err) }
    }),
    clearKey: async () => {
      try {
        cfg = await call('ai.set', { clearKey: true })
        toast('API key removed from this PC', 'ok')
        render()
      } catch (err) { fail(err) }
    },
    testKey: (t) => withBusy(t, async () => {
      try {
        const res = await call('ai.chat', { messages: [{ role: 'user', content: 'Reply with exactly: OK' }] })
        messageBox({ title: 'Provider test', ico: 'ok', text: `<b>${esc((cfg.defaults && cfg.defaults[res.provider] || {}).label || res.provider)}</b> answered using <b>${esc(res.model)}</b>:<br><span class="mono">${esc((res.reply || '').slice(0, 120))}</span>` })
      } catch (err) { messageBox({ title: 'Provider test failed', ico: 'error', text: esc((err && err.message) || String(err)) }) }
    }),
    scan: (t) => withBusy(t, () => runScan()),
    askAbout: (t) => {
      const idx = Number(t.dataset.idx)
      if (!scanResult) return
      if (idx < 0) {
        send('Give me a short health review of my Local Server 7 setup based on the live state: what looks good and what should I improve first?')
        return
      }
      const c = (scanResult.checks || [])[idx]
      if (c) send(`Explain this finding in simple terms and give me the exact steps to fix it:\n“${c.title}” — ${c.detail || ''}`)
    },
    goFix: (t) => {
      const fix = t.dataset.fix
      if (!fix) return
      if (fix === 'fixHosts' || fix === 'portDoctor' || fix === 'installPma' || fix === 'backupConfig') { location.hash = 'security'; return }
      location.hash = 'security'
    },
  })

  const onKey = (e) => {
    if (e.target.id !== 'ai-input') return
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const v = e.target.value; if (v.trim()) { e.target.value = ''; send(v) } }
  }
  root.addEventListener('keydown', onKey)

  const onChange = (e) => {
    if (e.target.id === 'ai-prov') {
      // refresh placeholders for the selected provider without saving yet
      const f = readProviderForm()
      const d = (cfg && cfg.defaults && cfg.defaults[f.provider]) || {}
      const m = root.querySelector('#ai-model'); const b = root.querySelector('#ai-base'); const tmp = root.querySelector('#ai-temp')
      if (m) m.placeholder = d.model || 'model name'
      if (b) b.placeholder = d.baseUrl || 'https://…/v1'
      if (tmp) tmp.disabled = false
    }
  }
  root.addEventListener('change', onChange)
  const onInput = (e) => {
    if (e.target.id === 'ai-temp') { const lbl = root.querySelector('label[for=ai-temp]'); if (lbl) lbl.textContent = `Temperature (${e.target.value})` }
  }
  root.addEventListener('input', onInput)

  return () => { unwire(); root.removeEventListener('keydown', onKey); root.removeEventListener('change', onChange); root.removeEventListener('input', onInput); root = null }
}
