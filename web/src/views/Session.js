// One session: conversation, live terminal, changes and activity log.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { html, api, clock, dayLabel, tilde, shortPath, local, unmark, modelChip, isCommand, opensPicker } from '../lib.js'
import { Icon } from '../icons.js'
import { Dot, DownInfo, Menu, PermissionCard, Skeleton, StatusPill, downOf } from '../components/parts.js'
import { Composer, DropZone } from '../components/Composer.js'
import { Message, ActivityLine } from '../components/Message.js'
import { Terminal } from '../components/Terminal.js'
import { Changes, recapText } from '../components/Changes.js'
import { ContextChip, LimitWarning } from '../components/Usage.js'
import { QuickReplies, awaitingReply } from '../components/QuickReplies.js'
import { QuestionCard, live } from '../components/Questions.js'
import {
  sessions, threads, permissions, route, navigate, sessionPath, loadThread, loadOlder,
  sessionAction, removeSession, readLatest, pendingSends, sendNow, interrupt, switcherOpen, modelSheet, questions,
} from '../store.js'

const TABS = [['chat', 'Conversation', 'chat'], ['terminal', 'Terminal', 'terminal'], ['changes', 'Changes', 'branch'], ['activity', 'Activity', 'activity']]

export function Session() {
  const { name, tab } = route.value
  const s = sessions.value[name]
  const [split, setSplit] = useState(local.get('neural.split', false))
  const [showAgents, setShowAgents] = useState(local.get('neural.showAgentMsgs', false))
  const toggleAgents = () => {
    local.set('neural.showAgentMsgs', !showAgents)
    setShowAgents(!showAgents)
  }
  const wide = useMedia('(min-width: 1180px)')
  const phone = useMedia('(max-width: 860px)')

  useEffect(() => {
    if (!threads.value[name]) loadThread(name).catch(() => {})
  }, [name])
  useEffect(() => {
    if (tab !== 'activity' && tab !== 'changes') readLatest(name)
  }, [name, tab, s?.last_message?.id])

  if (!s) {
    return html`<div class="scroll"><div class="page narrow"><div class="empty">
      There is no session called <span class="mono">${name}</span>.<br /><br />
      <button class="btn" onClick=${() => navigate('/')}>Back home</button>
    </div></div></div>`
  }

  const setTab = t => navigate(sessionPath(name, t), { replace: true })
  const toggleSplit = () => {
    local.set('neural.split', !split)
    setSplit(!split)
    if (!split && tab !== 'chat') setTab('chat')
  }
  const splitting = split && wide && tab === 'chat'
  const down = ['stopped', 'exited'].includes(s.status)
  const perms = permissions.value.filter(p => p.session === name)
  const asking = live(questions.value, name).length > 0
  const showDown = Boolean(downOf(s)) && ['exited', 'starting'].includes(s.status)
  const showNotice = !showDown && s.status_detail && (['attention', 'exited', 'limited'].includes(s.status) || (s.status === 'blocked' && perms.length === 0 && !asking))

  const menu = [
    phone && tab !== 'changes' && { label: 'Changes', icon: 'branch', run: () => setTab('changes') },
    phone && tab !== 'activity' && { label: 'Activity log', icon: 'activity', run: () => setTab('activity') },
    phone && tab !== 'chat' && { label: 'Conversation', icon: 'chat', run: () => setTab('chat') },
    s.role === 'orchestrator' && tab === 'chat' && { label: showAgents ? 'Fold session messages' : 'Show session messages', icon: 'chat', run: toggleAgents },
    { label: 'Model and effort', icon: 'settings', run: () => (modelSheet.value = name) },
    !down && { label: 'Fresh context', icon: 'restart', run: () => confirm(`Give ${name} a fresh context? It writes down where it is, then restarts fresh (not resumed) once it is idle.`)
      && sessionAction(name, 'handoff').catch(e => alert(e.message)) },
    { label: `Priority: ${s.priority ?? 'normal'}`, icon: 'up', run: () => {
      // normal → low → high → normal. Near a usage limit, low-priority sessions get only your messages.
      const next = { normal: 'low', low: 'high', high: 'normal' }[s.priority ?? 'normal']
      sessionAction(name, 'priority', { priority: next }).catch(e => alert(e.message))
    } },
    phone && '-',
    { label: down ? 'Start' : 'Restart', icon: 'restart', run: () => sessionAction(name, 'restart').catch(e => alert(e.message)) },
    !down && { label: 'Stop session', icon: 'stop', run: () => confirm(`Stop ${name}? Its conversation is kept and it can be started again.`) && sessionAction(name, 'stop').catch(e => alert(e.message)) },
    '-',
    { label: 'Remove from Neural', icon: 'trash', danger: true, run: async () => {
      if (!confirm(`Remove ${name}? This stops it and removes it from the list. Its messages stay in history.`)) return
      await removeSession(name).catch(e => alert(e.message))
      navigate('/')
    } },
  ]

  const back = () => (history.length > 1 ? history.back() : navigate('/'))
  const chip = modelChip(s)
  const subtitle = tab === 'terminal' ? 'terminal' : tab === 'activity' ? 'activity log' : tab === 'changes' ? 'changes' : [chip, shortPath(s.cwd, 30)].filter(Boolean).join(' · ')
  const ctx = s.context?.used != null && tab === 'chat' && html`<${ContextChip} s=${s} short=${true} /> · `

  return html`<section class="session">
    ${phone
      ? html`<header class="session-head compact">
          <button class="btn ghost icon-only" aria-label="Back" onClick=${back}><${Icon} name="back" /></button>
          <button class="title-btn" onClick=${() => (switcherOpen.value = true)} aria-label=${`${name}, ${s.status}. Switch session`}>
            <span class="name"><${Dot} status=${s.status} />${name}</span>
            <span class="sub">${ctx}${subtitle}${!s.channel_connected && !down ? ' · channel down' : ''}</span>
          </button>
          <button class=${`btn ghost icon-only ${tab === 'terminal' ? 'active' : ''}`} aria-label=${tab === 'terminal' ? 'Show conversation' : 'Show terminal'}
            aria-pressed=${tab === 'terminal'} onClick=${() => setTab(tab === 'terminal' ? 'chat' : 'terminal')}><${Icon} name="terminal" /></button>
          <${Menu} label="Session actions" items=${menu} />
        </header>`
      : html`<header class="session-head">
          <div class="title">
            <h1>${name} <${StatusPill} status=${s.status} background=${s.background} /></h1>
            <div class="meta">
              ${s.role === 'orchestrator' && html`<span>orchestrator</span>`}
              ${chip && html`<button class="model-chip" title="Change model or effort" onClick=${() => (modelSheet.value = name)}>${chip}</button>`}
              <${ContextChip} s=${s} />
              <span class="cwd" title=${s.cwd}>${tilde(s.cwd)}</span>
              ${!s.channel_connected && !down && html`<span>channel down</span>`}
            </div>
          </div>
          <div class="tools">
            <div class="tabs" role="tablist">
              ${TABS.map(([id, label, icon]) => html`<button role="tab" class=${`tab ${tab === id ? 'active' : ''}`} aria-selected=${tab === id}
                onClick=${() => setTab(id)}><${Icon} name=${icon} />${label}</button>`)}
            </div>
            ${wide && html`<button class=${`btn ghost icon-only split-toggle ${splitting ? 'active' : ''}`} title="Conversation and terminal side by side"
              aria-pressed=${splitting} onClick=${toggleSplit}><${Icon} name="split" /></button>`}
            <${Menu} label="Session actions" items=${menu} />
          </div>
        </header>`}

    ${showDown && html`<div class=${`notice ${s.status === 'exited' ? 'bad' : ''}`}><div class="down-body"><${DownInfo} s=${s} />${s.status === 'exited' && s.status_detail && html`<pre>${s.status_detail}</pre>`}</div></div>`}
    ${showNotice && html`<div class=${`notice ${s.status === 'exited' ? 'bad' : ''}`}><pre>${s.status_detail}</pre></div>`}
    ${perms.length > 0 && html`<div class="inline-perms">${perms.map(p => html`<${PermissionCard} p=${p} showSession=${false} key=${p.id} />`)}</div>`}

    <div class=${`panes ${splitting ? 'split' : ''}`}>
      ${tab === 'chat' && html`<div class="pane"><${Conversation} s=${s} showAgents=${showAgents} /></div>`}
      ${(tab === 'terminal' || splitting) && html`<div class="pane"><${Terminal} name=${name} key=${name} /></div>`}
      ${tab === 'changes' && html`<div class="pane"><${Changes} s=${s} /></div>`}
      ${tab === 'activity' && html`<div class="pane"><${ActivityLog} name=${name} status=${s.status} /></div>`}
    </div>
  </section>`
}

function useMedia(query) {
  const [match, setMatch] = useState(matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

function Conversation({ s, showAgents }) {
  const rows = threads.value[s.name]
  const pending = pendingSends.value.filter(p => p.to_name === s.name)
  const box = useRef(null)
  const composer = useRef(null)
  const stick = useRef(true)
  const [more, setMore] = useState(true)
  const [unseen, setUnseen] = useState(0)
  const lastCount = useRef(0)
  const [opened, setOpened] = useState(() => new Set())
  const toggleFold = key => setOpened(o => {
    const n = new Set(o)
    n.has(key) ? n.delete(key) : n.add(key)
    return n
  })
  const folding = s.role === 'orchestrator' && !showAgents
  const total = (rows?.length ?? 0) + pending.length
  // Only messages that show count as new: a folded report from another session isn't one the reader missed.
  const folded = folding ? foldedIn(rows ?? []) : new Set()
  const shown = total - folded.size
  const lastShown = useRef(0)

  const toBottom = (smooth = false) => {
    const el = box.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }
  // Stay pinned to the newest message unless the reader has scrolled up; count what arrives meanwhile.
  useLayoutEffect(() => {
    const grew = total > lastCount.current
    if (stick.current) toBottom()
    else if (grew && lastCount.current && shown > lastShown.current) setUnseen(n => n + (shown - lastShown.current))
    lastCount.current = total
    lastShown.current = shown
  }, [total, s.name])
  useLayoutEffect(() => {
    stick.current = true
    setUnseen(0)
    lastCount.current = 0
    lastShown.current = 0
    toBottom()
  }, [s.name])
  // The keyboard opening or closing resizes the thread; keep the bottom in view if that's where we were.
  useEffect(() => {
    const el = box.current
    if (!el || !window.ResizeObserver) return
    const ro = new ResizeObserver(() => stick.current && toBottom())
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const onScroll = e => {
    const el = e.currentTarget
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (stick.current && unseen) setUnseen(0)
  }
  // Dragging the conversation puts the keyboard away, as in Messages and ChatGPT.
  const touchY = useRef(null)
  const onTouchStart = e => (touchY.current = e.touches[0].clientY)
  const onTouchMove = e => {
    if (touchY.current === null) return
    if (Math.abs(e.touches[0].clientY - touchY.current) > 24 && document.activeElement?.tagName === 'TEXTAREA') {
      document.activeElement.blur()
      touchY.current = null
    }
  }
  const older = async () => {
    const el = box.current
    const before = el.scrollHeight
    stick.current = false
    const n = await loadOlder(s.name)
    if (n < 100) setMore(false)
    requestAnimationFrame(() => (el.scrollTop += el.scrollHeight - before))
  }
  const quote = text => composer.current?.insert(text)
  const send = (body, ids, previews) => {
    sendNow(s.name, body, ids, previews)
    // A command that opens a picker (plain /model, /effort, …) is answered in the terminal, so show it.
    if (!ids.length && isCommand(body) && opensPicker(body)) navigate(sessionPath(s.name, 'terminal'), { replace: true })
    stick.current = true
    requestAnimationFrame(() => toBottom(true))
  }

  const down = ['stopped', 'exited'].includes(s.status) || !s.channel_connected
  // In an orchestrator's chat, traffic between it and other sessions (reports, its tasks, Neural's notices) is folded
  // into one tappable row per run, so the conversation with the user reads on its own. Nothing is hidden from the
  // session itself, and each message is still in the other session's thread.
  const items = []
  let lastDay = ''
  let prev = null
  let fold = []
  const dayOf = m => {
    const day = dayLabel(m.ts)
    if (day !== lastDay) {
      items.push(html`<div class="day" key=${`d${m.id ?? m.key}`}>${day}</div>`)
      lastDay = day
      prev = null
    }
  }
  const show = m => {
    const continued = prev && prev.from_name === m.from_name && prev.to_name === m.to_name && Date.parse(m.ts) - Date.parse(prev.ts) < 5 * 60_000
    items.push(html`<${Message} m=${m} context=${s.name} continued=${continued} onQuote=${quote} key=${m.key ?? m.id} />`)
    prev = m
  }
  const flush = () => {
    if (!fold.length) return
    const key = fold[0].id ?? fold[0].key
    dayOf(fold[0])
    if (opened.has(key)) {
      items.push(html`<${AgentFold} self=${s.name} msgs=${fold} open=${true} onToggle=${() => toggleFold(key)} key=${`f${key}`} />`)
      prev = null
      for (const m of fold) show(m)
      prev = null
    } else {
      items.push(html`<${AgentFold} self=${s.name} msgs=${fold} open=${false} onToggle=${() => toggleFold(key)} key=${`f${key}`} />`)
      prev = null
    }
    fold = []
  }
  for (const m of [...(rows ?? []), ...pending]) {
    if (folded.has(m)) {
      if (fold.length && dayLabel(fold[0].ts) !== dayLabel(m.ts)) flush()
      fold.push(m)
      continue
    }
    flush()
    dayOf(m)
    show(m)
  }
  flush()

  return html`<${DropZone} class="conversation" onFiles=${files => composer.current?.addFiles(files)} label=${`Drop to send to ${s.name}`}>
    <div class="thread" ref=${box} onScroll=${onScroll} onTouchStart=${onTouchStart} onTouchMove=${onTouchMove}>
      <div class="thread-inner">
        ${rows && rows.length >= 200 && more && html`<button class="btn ghost sm load-more" onClick=${older}>Load earlier messages</button>`}
        ${rows === undefined ? html`<${Skeleton} kind="chat" n=${3} />`
          : items.length === 0 ? html`<div class="empty">No messages yet. Say something to <span class="mono">${s.name}</span>.</div>`
          : items}
        ${live(questions.value, s.name).map(q => html`<${QuestionCard} q=${q} key=${`q${q.id}`} />`)}
        <${ActivityLine} s=${s} />
      </div>
    </div>
    ${unseen > 0 && html`<button class="jump" onClick=${() => { stick.current = true; setUnseen(0); toBottom(true) }}>
      <${Icon} name="down" size=${14} />${unseen} new</button>`}
    <div class="composer-wrap">
      ${awaitingReply(s, rows, pending) && html`<${QuickReplies} name=${s.name} onHold=${t => composer.current?.insert(t)} />`}
      <${LimitWarning} />
      <${Composer} placeholder=${`Message ${s.name}`} autofocus=${true} draftKey=${s.name} onSend=${send}
        onReady=${apiRef => (composer.current = apiRef)}
        stoppable=${s.status === 'working'} onStop=${() => interrupt(s.name).catch(e => alert(e.message))} />
      <div class="composer-hint">
        <span>↵ send · ⇧↵ new line · paste or drop files to attach</span>
        ${down && html`<span class="warn">${s.name} isn't connected; messages wait and are delivered when it is back</span>`}
      </div>
    </div>
  </${DropZone}>`
}

/** The messages an orchestrator's chat folds away: traffic with other sessions and Neural, and a turn's terminal
 *  text (source stop_hook) when the turn already answered the user with reply. That text is only the answer when
 *  nothing was sent since the user's last message. */
function foldedIn(rows) {
  const out = new Set()
  let replied = false
  for (const m of rows) {
    if (m.from_name === 'user') replied = false
    else if (m.to_name !== 'user') out.add(m)
    else if (m.source !== 'stop_hook') replied = true
    else if (replied) out.add(m)
  }
  return out
}

// One line standing for a run of messages between the orchestrator and other sessions: how many, with whom, and when.
// A terminal note is main's end-of-turn text that never went out with reply. Tapping it shows them in place.
function AgentFold({ self, msgs, open, onToggle }) {
  const names = [...new Set(msgs.map(m => (m.source === 'stop_hook' ? 'terminal' : m.from_name === self ? m.to_name : m.from_name)))]
  const kind = msgs.every(m => m.source === 'stop_hook') ? 'terminal note' : msgs.some(m => m.source === 'stop_hook') ? 'message' : 'session message'
  const last = msgs[msgs.length - 1]
  const n = msgs.length
  return html`<button class=${`agent-fold ${open ? 'open' : ''}`} aria-expanded=${open} onClick=${onToggle}>
    <span class="af-head"><${Icon} name="next" size=${12} />
      <span class="af-count">${n} ${kind}${n === 1 ? '' : 's'}</span>
      ${kind !== 'terminal note' && html`<span class="af-who">${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}</span>`}
      <span class="af-time">${clock(last.ts)}</span></span>
  </button>`
}

const EVENT_TEXT = {
  'hook:SessionStart': 'Session started',
  'hook:UserPromptSubmit': 'Turn started',
  'hook:Stop': 'Turn finished',
  'hook:Notification': 'Waiting on the user',
  'hook:SessionEnd': 'Session ended',
  'hook:PreCompact': 'Compacting context',
  'channel-connected': 'Channel connected',
  'channel-disconnected': 'Channel disconnected',
  spawn: 'Launched',
  dialog: 'Answered a startup prompt',
  exited: 'Process exited',
  'startup-timeout': 'Startup stalled',
  'fallback-paste': 'Message typed into the terminal',
  'fallback-failed': 'Fallback delivery failed',
  'restart-failed': 'Restart failed',
  health: 'Went down',
  recovered: 'Healthy again',
  'install-fixed': 'Claude Code runs again',
  'refresh-failed': 'Refresh skipped',
  'turn-recap': 'Changes in the turn',
  'usage-limit': 'Usage limit reached',
  'limit-reset': 'Usage limit reset',
  'auto-continue': 'Told to carry on',
  refresh: 'Restarted to pick up an update to Neural',
}

function detail(e) {
  let p
  try {
    p = JSON.parse(e.payload)
  } catch {
    return ''
  }
  if (!p) return ''
  if (e.event === 'hook:UserPromptSubmit') return unmark(String(p.prompt ?? '').replace(/<[^>]+>/g, ' '))
  if (e.event === 'hook:Stop') return unmark(String(p.last_assistant_message ?? ''))
  if (e.event === 'hook:Notification') return p.message ?? ''
  if (e.event === 'hook:SessionStart') return p.source ?? ''
  if (e.event === 'hook:SessionEnd') return p.reason ?? ''
  if (e.event === 'dialog') return p.dialog ?? ''
  if (e.event === 'turn-recap') return recapText(p)
  if (e.event === 'usage-limit') return p.text ?? ''
  if (e.event === 'spawn') return p.resume ? 'resuming its conversation' : 'new conversation'
  if (p.message_id) return `message ${p.message_id}`
  return p.error ?? ''
}

function ActivityLog({ name, status }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    api('GET', `/api/events/${encodeURIComponent(name)}`).then(setRows, () => setRows([]))
  }, [name, status])
  if (!rows) return html`<div class="thread"><${Skeleton} kind="chat" n=${4} /></div>`
  if (!rows.length) return html`<div class="empty">Nothing recorded yet.</div>`
  return html`<div class="thread"><div class="log">
    ${rows.map(e => html`<div class="log-row" key=${e.id}>
      <span class="t" title=${new Date(e.ts).toLocaleString()}>${dayLabel(e.ts) === 'Today' ? clock(e.ts) : `${dayLabel(e.ts).split(' ').slice(0, 2).join(' ')}`}</span>
      <span class="e">${EVENT_TEXT[e.event] ?? e.event}</span>
      <span class="d" title=${detail(e)}>${detail(e)}</span>
    </div>`)}
  </div></div>`
}
