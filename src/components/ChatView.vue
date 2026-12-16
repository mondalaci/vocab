<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SessionSummary } from '@/api'
import MessageCard from '@/components/MessageCard.vue'

interface Bubble {
  key: string
  role: 'user' | 'assistant'
  content: string
  streaming?: boolean
}

const props = defineProps<{
  bubbles: Bubble[]
  busy: boolean
  sessions: SessionSummary[]
}>()

const emit = defineEmits<{
  send: [mode: 'new' | 'continue']
  stop: []
  speak: [text: string]
  open: [id: string]
}>()

const draft = defineModel<string>('draft', { required: true })
const input = ref<HTMLTextAreaElement | null>(null)

const starters = computed(() => props.sessions.slice(0, 6))

/** Enter starts a new conversation; the button on its own does the same. */
function submit(mode: 'new' | 'continue' = 'new'): void {
  if (!draft.value.trim() || props.busy) return
  emit('send', mode)
}

/**
 * Enter: a fresh translation. Ctrl+Enter: a follow-up in the thread on screen.
 * Shift+Enter falls through to the textarea, so it types a line break.
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.altKey || event.shiftKey) return
  event.preventDefault()
  submit(event.ctrlKey || event.metaKey ? 'continue' : 'new')
}

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="transcript scroll">
    <div v-if="!bubbles.length" class="empty">
      <p class="empty__lead">Type a word in either language.</p>
      <p class="empty__sub">
        English or Hungarian — the direction is detected, and the pill decides when a word could be
        either. <kbd>Enter</kbd> starts a new
        translation, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> asks a follow-up like <em>vs haste</em>
        or <em>more examples</em> in the thread on screen, and
        <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line.
      </p>
      <div v-if="starters.length" class="empty__recent">
        <button
          v-for="entry in starters"
          :key="entry.id"
          class="pill"
          @click="emit('open', entry.id)"
        >
          {{ entry.term || entry.title }}
        </button>
      </div>
    </div>

    <template v-for="bubble in bubbles" :key="bubble.key">
      <p v-if="bubble.role === 'user'" class="said">{{ bubble.content }}</p>
      <MessageCard
        v-else
        :content="bubble.content"
        :streaming="Boolean(bubble.streaming)"
        @speak="emit('speak', $event)"
      />
    </template>
  </div>

  <form class="composer" @submit.prevent="submit('new')">
    <textarea
      ref="input"
      v-model="draft"
      class="field composer__input"
      rows="1"
      placeholder="word or phrase — ↵ new, Ctrl+↵ follow-up, Shift+↵ newline"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      @keydown="onKeydown"
    />
    <button v-if="busy" class="composer__go" type="button" @click="emit('stop')">Stop</button>
    <template v-else>
      <button
        v-if="bubbles.length"
        class="composer__follow"
        type="button"
        :disabled="!draft.trim()"
        title="Ask a follow-up in this thread (Ctrl+Enter)"
        @click="submit('continue')"
      >
        Follow up
      </button>
      <button class="composer__go" type="submit" :disabled="!draft.trim()">Look up</button>
    </template>
  </form>
</template>

<style scoped>
.transcript {
  flex: 1;
  min-height: 0;
  padding: 10px 12px 4px;
  overflow-y: auto;
}

.empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6vh 2px 0;
  color: var(--muted);
}

.empty__lead {
  margin: 0;
  color: var(--text);
  font-size: 15px;
}

.empty__sub {
  margin: 0;
  max-width: 36rem;
  font-size: 13px;
  line-height: 1.65;
}

.empty__recent {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 12px;
}

/* The user's own words, in the raised panel colour Slate uses for its fields. */
.said {
  margin: 10px 0 8px auto;
  width: fit-content;
  max-width: 72%;
  padding: 5px 10px;
  color: var(--text);
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg) var(--radius-lg) 2px var(--radius-lg);
  font-size: 14px;
}

.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 10px 10px;
  border-top: 1px solid rgb(35 39 47 / 70%);
}

.composer__input {
  flex: 1;
  min-height: var(--tap);
  max-height: 26vh;
  padding: 6px 10px;
  font-size: 14px;
  line-height: 1.5;
  resize: none;
}

/* Slate's primary button: a muted blue plate with a brighter border, never a
   saturated fill. */
.composer__go {
  flex: none;
  min-height: var(--tap);
  padding: 0 14px;
  color: var(--text);
  background: #2b3d5f;
  border: 1px solid #3d5a8f;
  border-radius: var(--radius-lg);
}

.composer__go:not(:disabled):hover {
  border-color: var(--accent);
}

.composer__go:disabled,
.composer__follow:disabled {
  color: var(--faint);
  background: transparent;
  border-color: var(--line);
  cursor: default;
}

.composer__follow {
  flex: none;
  min-height: var(--tap);
  padding: 0 12px;
  color: var(--muted);
  background: transparent;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.composer__follow:not(:disabled):hover {
  color: var(--text);
  border-color: #454e5e;
}
</style>
