<script setup lang="ts">
import { computed } from 'vue'
import { renderMarkdown } from '@/lib/markdown'

const props = defineProps<{
  content: string
  streaming: boolean
}>()

const emit = defineEmits<{ speak: [text: string] }>()

const html = computed(() => renderMarkdown(props.content))

/**
 * Only the words worth hearing get pronounced: the prompt bolds the English
 * words with `**` (the headword, every English sense, both sides of a comparison)
 * and the Hungarian ones with `__`, which `lib/markdown.ts` renders as a quiet
 * strong. A click on an English word speaks that word alone; a Hungarian one is
 * marked but never said — the voice mangles it. Reading the whole answer aloud
 * was never wanted.
 */
function onClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (target?.closest('.quiet')) return
  const bold = target?.closest('strong')
  const word = bold?.textContent?.trim()
  if (!word) return
  event.stopPropagation()
  emit('speak', word)
}
</script>

<template>
  <article class="answer">
    <!-- Markdown is sanitised in lib/markdown.ts before it reaches the DOM. -->
    <div
      class="md"
      :class="{ 'md--streaming': streaming, 'md--empty': streaming && !content }"
      v-html="html"
      @click="onClick"
    />
  </article>
</template>

<style scoped>
.answer {
  padding: 2px 0 12px;
  border-bottom: 1px solid var(--line);
}

.answer:last-child {
  border-bottom: 0;
}

.md {
  color: var(--text);
  font-size: 14.5px;
  line-height: 1.6;
  word-break: break-word;
}

.md :deep(p) {
  margin: 0 0 0.6em;
}

.md :deep(p:last-child),
.md :deep(ol:last-child),
.md :deep(ul:last-child) {
  margin-bottom: 0;
}

.md :deep(strong) {
  color: var(--accent);
  font-weight: 600;
  /* Every **bold** word is a pronounce button; say so on hover. */
  cursor: pointer;
  border-radius: 3px;
}

/* A Hungarian word: bold and marked, but not a button — it is never spoken. */
.md :deep(strong.quiet) {
  cursor: default;
}

.md :deep(strong:not(.quiet):hover) {
  text-decoration: underline;
  text-decoration-style: dotted;
  background: rgb(122 162 247 / 10%);
}

.md :deep(strong:not(.quiet):active) {
  background: rgb(122 162 247 / 22%);
}

.md :deep(em) {
  color: var(--muted);
  font-style: italic;
}

.md :deep(ol),
.md :deep(ul) {
  margin: 0 0 0.6em;
  padding-left: 1.35em;
}

.md :deep(li) {
  margin-bottom: 0.25em;
}

.md :deep(code) {
  padding: 0.1em 0.35em;
  background: var(--panel);
  border-radius: var(--radius-sm);
  font-family: var(--mono);
  font-size: 0.92em;
}

.md--streaming :deep(p:last-child)::after,
.md--empty::after {
  content: '▍';
  color: var(--accent);
  animation: blink 1s steps(2, start) infinite;
}

@keyframes blink {
  to {
    visibility: hidden;
  }
}
</style>
