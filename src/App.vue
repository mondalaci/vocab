<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api, chat, type ChatEvent, type SessionSummary, type Status } from '@/api'
import { toast, toasts } from '@/lib/toast'
import { settings } from '@/lib/settings'
import ChatView from '@/components/ChatView.vue'
import SessionPanel from '@/components/SessionPanel.vue'
import SettingsPanel from '@/components/SettingsPanel.vue'

interface Bubble {
  key: string
  role: 'user' | 'assistant'
  content: string
  streaming?: boolean
}

type View = 'chat' | 'sessions' | 'settings'

const status = ref<Status | null>(null)
const sessions = ref<SessionSummary[]>([])
const sessionId = ref('')
const term = ref<string | null>(null)
const direction = ref<'en-hu' | 'hu-en'>('en-hu')
const bubbles = ref<Bubble[]>([])
const view = ref<View>('chat')
const busy = ref(false)
const draft = ref('')

let controller: AbortController | null = null
let key = 0

const overlay = window.overlay

/**
 * The pair reads source-first with a two-headed arrow: translation goes both
 * ways, so the arrow cannot carry the direction, but the order can. Whichever
 * language is on the left is the thread's source language, and it is also the
 * tie-break the server uses: a word that is clearly one language decides for
 * itself, and only a word that could be either is read as the left one.
 */
const languagePair = computed(() => {
  const languages = status.value?.languages
  const english = languages?.source.native ?? 'English'
  const hungarian = languages?.target.native ?? 'magyar'
  return direction.value === 'en-hu'
    ? { source: english, target: hungarian }
    : { source: hungarian, target: english }
})

async function loadSessions(query = ''): Promise<void> {
  try {
    sessions.value = (await api.sessions(query)).sessions
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Cannot read the sessions', 'error')
  }
}

async function loadStatus(): Promise<void> {
  try {
    status.value = await api.status()
    settings.hideOnBlur = status.value ? settings.hideOnBlur : false
    overlay?.setHideOnBlur(settings.hideOnBlur)
  } catch (error) {
    toast(error instanceof Error ? error.message : 'The server is not answering', 'error', 6000)
  }
}

function applySession(
  id: string,
  next: { term?: string | null; direction?: 'en-hu' | 'hu-en' },
  messages: { role: 'user' | 'assistant'; content: string }[] = [],
): void {
  sessionId.value = id
  settings.lastSessionId = id
  term.value = next.term ?? null
  if (next.direction) direction.value = next.direction
  bubbles.value = messages.map((message) => ({
    key: `m${key++}`,
    role: message.role,
    content: message.content,
  }))
}

async function openSession(id: string): Promise<void> {
  try {
    const found = await api.session(id)
    applySession(
      id,
      { term: found.session.term, direction: found.session.direction },
      found.messages,
    )
    view.value = 'chat'
    focusComposer()
  } catch (error) {
    // A remembered session can be gone (deleted, or the database was cleaned):
    // fall back to a fresh chat rather than complaining on startup.
    if (settings.lastSessionId === id) settings.lastSessionId = ''
    sessionId.value = ''
    term.value = null
    bubbles.value = []
    if (error instanceof Error && !/no such session/i.test(error.message)) {
      toast(error.message, 'error')
    }
  }
}

async function newSession(): Promise<void> {
  abort()
  sessionId.value = ''
  settings.lastSessionId = ''
  term.value = null
  bubbles.value = []
  draft.value = ''
  view.value = 'chat'
  focusComposer()
}

async function send(mode: 'new' | 'continue' = 'new'): Promise<void> {
  const text = draft.value.trim()
  if (!text || busy.value) return
  draft.value = ''
  view.value = 'chat'

  // Enter starts a new conversation, so whatever was on screen belongs to the
  // previous thread: it is already saved, and leaving it visible would suggest
  // the follow-up went into it.
  if (mode === 'new') {
    sessionId.value = ''
    settings.lastSessionId = ''
    term.value = null
    bubbles.value = []
  }

  bubbles.value.push({ key: `u${key++}`, role: 'user', content: text })
  const answer: Bubble = { key: `a${key++}`, role: 'assistant', content: '', streaming: true }
  bubbles.value.push(answer)

  busy.value = true
  const active = new AbortController()
  controller = active

  let completed = false
  // An error already has its own toast; the generic empty-answer toast below
  // must not stack on top of it and hide the actual cause.
  let reported = false

  try {
    await chat(
      {
        text,
        ...(sessionId.value ? { sessionId: sessionId.value } : {}),
        ...(sessionId.value ? {} : { direction: direction.value }),
      },
      (event: ChatEvent) => {
        if (event.type === 'meta') {
          applyMeta(event)
        } else if (event.type === 'delta') {
          answer.content += event.text
          scrollToEnd()
        } else if (event.type === 'done') {
          busy.value = false
          void loadSessions()
          if (status.value) status.value.counts.messages += 1
        }
      },
      active.signal,
    )
    completed = !active.signal.aborted
  } catch (error) {
    answer.streaming = false
    if (!active.signal.aborted) {
      reported = true
      const message = error instanceof Error ? error.message : 'The look-up failed.'
      toast(message, 'error', 6000)
      if (!answer.content) bubbles.value = bubbles.value.filter((bubble) => bubble !== answer)
    }
  } finally {
    if (controller === active) controller = null
    answer.streaming = false
    busy.value = false
    // A stream that ends without a single token (server restarted mid-request,
    // or the model said nothing) should not leave an empty card behind.
    if (!answer.content.trim()) {
      bubbles.value = bubbles.value.filter((bubble) => bubble !== answer)
      if (!active.signal.aborted && !reported) {
        toast('No answer came back — try again.', 'error', 5000)
      }
    }
    scrollToEnd()
  }

  // The answer is on screen and complete: the voice follows the look-up instead
  // of racing it, so you read the word first and hear it second.
  if (completed && answer.content.trim()) autoSpeakAnswer()
}

function applyMeta(event: Extract<ChatEvent, { type: 'meta' }>): void {
  sessionId.value = event.sessionId
  settings.lastSessionId = event.sessionId
  if (event.fresh) {
    term.value = event.term
    direction.value = event.direction
  }
}

function abort(): void {
  controller?.abort()
  controller = null
  busy.value = false
}

/** Everything the user hears comes out of this machine, not the browser. */
async function play(text: string): Promise<void> {
  const trimmed = text.trim()
  if (!trimmed) return
  if (!status.value?.tts.available || !settings.playOnHost) {
    toast('Speech is switched off, or the server has no key.', 'error', 5000)
    return
  }
  try {
    const result = await api.speak({
      text: trimmed.slice(0, 1200),
      ...(settings.voice ? { voice: settings.voice } : {}),
    })
    if (result.playError) toast(`Playback on this machine: ${result.playError}`, 'error', 6000)
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Speech failed', 'error', 6000)
  }
}

/**
 * Alt+S toggles: while a clip is still playing the chord is a stop button,
 * otherwise it says the session's word. The playback is owned by the main
 * process, so its answer — not a renderer flag — is what decides, and a clip
 * that outlives the look-up still stops on the second press.
 *
 * Clicking a bold word is not a toggle: the user pointed at a word and wants to
 * hear that word, which cuts off whatever was playing.
 */
async function toggleSpeech(): Promise<void> {
  try {
    const { stopped } = await api.stopSpeech()
    if (stopped) return
  } catch {
    /* nothing was playing, or nothing could be stopped — say the word anyway */
  }
  const word = speakableWord()
  if (!word) {
    toast('Nothing English to say here.', 'info', 4000)
    return
  }
  await play(word)
}

/**
 * Says the English word once the answer has arrived. The voice follows the look-up
 * rather than racing it — you read the word, then hear it — and it stays quiet
 * when speech is switched off, because the settings already say so.
 */
function autoSpeakAnswer(): void {
  if (!settings.autoSpeak || !settings.playOnHost || !status.value?.tts.available) return
  const word = speakableWord()
  if (word) void play(word)
}

async function stopSpeaking(): Promise<void> {
  try {
    await api.stopSpeech()
  } catch {
    /* nothing to stop */
  }
}

async function flipDirection(): Promise<void> {
  direction.value = direction.value === 'en-hu' ? 'hu-en' : 'en-hu'
  if (sessionId.value) {
    try {
      await api.setDirection(sessionId.value, direction.value)
    } catch {
      /* the next turn simply keeps the old direction server-side */
    }
  }
}

async function removeSession(id: string): Promise<void> {
  try {
    await api.removeSession(id)
    if (id === sessionId.value) await newSession()
    await loadSessions()
    toast('Session deleted', 'success')
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Could not delete it', 'error')
  }
}

function hide(): void {
  overlay?.hide()
}

/**
 * The word Alt+S and auto-speak say: the first `**bold**` word of the last
 * answer, which is English by the prompt's convention — the headword in EN→HU,
 * the first sense in HU→EN. Hungarian words are `__`-bolded and never spoken, so
 * a HU→EN answer says its English equivalent instead of the word that was typed.
 */
function speakableWord(): string {
  const last = [...bubbles.value].reverse().find((bubble) => bubble.role === 'assistant')
  const bold = [...(last?.content ?? '').matchAll(/\*\*([^*\n]+?)\*\*/g)].map((match) =>
    (match[1] ?? '').replace(/\*.*$/, '').trim(),
  )
  // A transcript from before the `__` convention still bolds the Hungarian
  // headword with asterisks; it is the word that was typed, so skip it.
  const typed = (term.value ?? '').toLowerCase()
  const usable = direction.value === 'hu-en' && bold[0]?.toLowerCase() === typed ? bold.slice(1) : bold
  const word = usable.find(Boolean)
  if (word) return word
  // An answer with no bold at all (an error, an old transcript) falls back to the
  // typed term, which is only English in the EN→HU direction.
  return direction.value === 'en-hu' ? (term.value ?? '') : ''
}

function focusComposer(): void {
  void nextTick(() => document.querySelector<HTMLTextAreaElement>('.composer__input')?.focus())
}

function scrollToEnd(): void {
  void nextTick(() => {
    const list = document.querySelector('.transcript')
    if (list) list.scrollTop = list.scrollHeight
  })
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    if (busy.value) abort()
    else if (view.value !== 'chat') view.value = 'chat'
    else hide()
    return
  }
  if (event.altKey && event.key.toLowerCase() === 'c') {
    event.preventDefault()
    // Alt+C puts the caret back in the composer from wherever it wandered off to.
    view.value = 'chat'
    focusComposer()
    return
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 's') {
    event.preventDefault()
    // Alt+S says the session's word from anywhere in the overlay, composer
    // included: the words being translated are the ones worth hearing, and
    // every bold word is clickable on its own. A second press stops the clip.
    void toggleSpeech()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    view.value = view.value === 'sessions' ? 'chat' : 'sessions'
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    void newSession()
  }
}

watch(view, (next) => {
  if (next === 'sessions') void loadSessions()
})

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  overlay?.onShown(() => focusComposer())
  await loadStatus()
  if (settings.lastSessionId) await openSession(settings.lastSessionId)
  else focusComposer()
  await loadSessions()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  abort()
  void stopSpeaking()
})
</script>

<template>
  <div class="stage" @click.self="hide">
    <main class="card" role="dialog" aria-label="vocab lookup">
      <header class="head">
        <div class="head__left">
          <strong class="head__title">vocab</strong>
          <button
            class="pill pill--dir"
            :title="`Translate the other way round (${languagePair.source} is the source language, and wins when a word could be either)`"
            @click="flipDirection"
          >
            <span class="pill__side pill__side--source">{{ languagePair.source }}</span>
            <span class="pill__arrow" aria-hidden="true">↔</span>
            <span class="pill__side pill__side--target">{{ languagePair.target }}</span>
          </button>
          <span v-if="term" class="head__term">{{ term }}</span>
        </div>
        <nav class="head__right">
          <button
            class="icon-btn"
            :data-active="view === 'sessions'"
            title="Sessions (Ctrl+K)"
            @click="view = view === 'sessions' ? 'chat' : 'sessions'"
          >
            <span aria-hidden="true">≡</span><span class="sr-only">Sessions</span>
          </button>
          <button class="icon-btn" title="New session (Ctrl+N)" @click="newSession">
            <span aria-hidden="true">＋</span><span class="sr-only">New session</span>
          </button>
          <button
            class="icon-btn"
            :data-active="view === 'settings'"
            title="Settings"
            @click="view = view === 'settings' ? 'chat' : 'settings'"
          >
            <span aria-hidden="true">⚙</span><span class="sr-only">Settings</span>
          </button>
          <button class="icon-btn icon-btn--close" title="Hide (Esc)" @click="hide">
            <span aria-hidden="true">✕</span><span class="sr-only">Hide</span>
          </button>
        </nav>
      </header>

      <div v-if="busy" class="progress" role="progressbar" aria-label="Look-up in progress" />

      <SessionPanel
        v-if="view === 'sessions'"
        :sessions="sessions"
        :active-id="sessionId"
        @open="openSession"
        @remove="removeSession"
        @new="newSession"
      />

      <SettingsPanel v-else-if="view === 'settings' && status" :status="status" />

      <ChatView
        v-else
        v-model:draft="draft"
        :bubbles="bubbles"
        :busy="busy"
        :sessions="sessions"
        @send="send"
        @stop="abort"
        @speak="play"
        @open="openSession"
      />

      <footer class="foot">
        <span><kbd>↵</kbd> new</span>
        <span><kbd>Ctrl</kbd>+<kbd>↵</kbd> follow-up</span>
        <span><kbd>Shift</kbd>+<kbd>↵</kbd> line break</span>
        <span><kbd>Alt</kbd>+<kbd>S</kbd> say</span>
        <span v-if="status"><kbd>{{ status.hotkey }}</kbd> toggle</span>
      </footer>
    </main>

    <ol class="toasts">
      <li v-for="item in toasts" :key="item.id" :class="['toast', `toast--${item.kind}`]">
        {{ item.message }}
      </li>
    </ol>
  </div>
</template>

<style scoped>
.stage {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  /* The screen behind stays undimmed; only the card is drawn. */
  padding: 1.5vh 1.5vw;
}

/* The window's surface, like Slate's: opaque, square, and framed by one grey
   pixel. The grey frame is the only separation there is: a shadow would be a
   dark rectangle drawn on the screen behind, and nothing here may darken what
   the overlay is floating over — the same reason the window has no scrim. */
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  /* One width for the whole session. Sizing to the content made the card widen
     as an answer streamed in, which read as the window itself changing size mid
     look-up; the readable ceiling is now the width, small screens aside. */
  width: min(48rem, 96vw);
  height: min(46rem, 94vh);
  background: var(--bg);
  border: 1px solid var(--edge);
  border-radius: 12px;
  overflow: hidden;
}

/* The bar is the title and the handle, as in Slate: the brand recedes, the
   controls sit at the right edge. */
.head {
  flex: 0 0 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 36px;
  padding: 0 5px 0 12px;
  background: var(--bar);
  border-bottom: 1px solid rgb(35 39 47 / 70%);
}

.head__left,
.head__right {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.head__right {
  gap: 2px;
}

.head__title {
  font-family: var(--sans);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #6c7584;
  pointer-events: none;
}

.head__term {
  overflow: hidden;
  color: var(--muted);
  font-size: 12.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The pill is the direction control, and the only thing in it that says which
   way round the thread runs is the side that is lit: the source language is
   bright, the target recedes. */
.pill__side--source {
  color: var(--text);
}

.pill:hover .pill__side--source {
  color: #ffffff;
}

.pill__arrow {
  color: var(--faint);
}

/* A hairline under the header: the look-up is running, and the answer itself
   streams into the transcript below. */
.progress {
  position: relative;
  flex: none;
  height: 1px;
  background: var(--line);
  overflow: hidden;
}

.progress::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 35%;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  animation: slide 1.15s ease-in-out infinite;
}

@keyframes slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(390%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .progress::before {
    width: 100%;
    animation: none;
    opacity: 0.6;
  }
}

.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  padding: 4px 12px 5px;
  border-top: 1px solid rgb(35 39 47 / 70%);
  color: var(--faint);
  font-size: 11px;
  white-space: nowrap;
}

.foot > span {
  flex: none;
}

.toasts {
  position: absolute;
  left: 50%;
  bottom: 3vh;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  transform: translateX(-50%);
}

.toast {
  max-width: 34rem;
  padding: 6px 10px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-left: 2px solid var(--accent);
  border-radius: var(--radius-lg);
  font-size: 12px;
}

.toast--success {
  border-left-color: var(--ok);
}

.toast--error {
  border-left-color: var(--danger);
}
</style>
