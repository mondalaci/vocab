<script setup lang="ts">
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
  SwitchRoot,
  SwitchThumb,
} from 'reka-ui'
import type { Status } from '@/api'
import { settings } from '@/lib/settings'

const props = defineProps<{ status: Status }>()

const VOICES = ['Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe',
  'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib',
  'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird']

const TOGGLES = [
  { key: 'playOnHost', label: 'Speak on this machine', hint: `${props.status.tts.player ?? 'no player'} → the default sink` },
  { key: 'autoSpeak', label: 'Say the word automatically', hint: 'When the answer arrives' },
  { key: 'hideOnBlur', label: 'Hide when it loses focus', hint: 'Coming back means pressing the hotkey again' },
] as const

function setHideOnBlur(): void {
  window.overlay?.setHideOnBlur(settings.hideOnBlur)
}

function quit(): void {
  window.overlay?.quit()
}
</script>

<template>
  <section class="panel scroll">
    <div class="group">
      <label class="group__label" for="voice-select">Voice</label>
      <SelectRoot v-model="settings.voice">
        <SelectTrigger id="voice-select" class="field select">
          <SelectValue>{{ settings.voice || `default (${status.tts.voice})` }}</SelectValue>
          <span aria-hidden="true" class="select__chevron">⌄</span>
        </SelectTrigger>
        <SelectPortal disabled>
          <SelectContent class="select__content" position="popper" :side-offset="6">
            <SelectViewport class="select__viewport">
              <SelectItem class="select__item" value="">
                <SelectItemText>Default ({{ status.tts.voice }})</SelectItemText>
                <SelectItemIndicator class="select__tick">✓</SelectItemIndicator>
              </SelectItem>
              <SelectItem v-for="voice in VOICES" :key="voice" class="select__item" :value="voice">
                <SelectItemText>{{ voice }}</SelectItemText>
                <SelectItemIndicator class="select__tick">✓</SelectItemIndicator>
              </SelectItem>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>
      <p class="hint">
        <kbd>Alt</kbd>+<kbd>S</kbd> says the answer's English word · click a bold English word to hear
        just that one. Hungarian is never spoken.
      </p>
    </div>

    <div class="group">
      <span class="group__label">Behaviour</span>
      <ul class="toggles">
        <li v-for="toggle in TOGGLES" :key="toggle.key" class="toggles__row">
          <span class="toggles__text">
            <span class="toggles__label">{{ toggle.label }}</span>
            <span class="toggles__hint">{{ toggle.hint }}</span>
          </span>
          <SwitchRoot
            v-model="settings[toggle.key]"
            class="switch"
            @update:model-value="toggle.key === 'hideOnBlur' && setHideOnBlur()"
          >
            <SwitchThumb class="switch__thumb" />
          </SwitchRoot>
        </li>
      </ul>
    </div>

    <div class="group">
      <span class="group__label">Runtime</span>
      <dl class="facts">
        <dt>model</dt>
        <dd>{{ status.model }}</dd>
        <dt>speech</dt>
        <dd>
          {{ status.tts.model }} · {{ status.tts.player ?? 'no player found' }}
          <span v-if="!status.tts.available"> (unavailable)</span>
        </dd>
        <dt>hotkey</dt>
        <dd>{{ status.hotkey }}</dd>
        <dt>database</dt>
        <dd class="facts__path">{{ status.database }}</dd>
        <dt>config</dt>
        <dd class="facts__path">
          {{ status.configFile }}<span v-if="status.usingDefaults"> — missing, defaults in use</span>
        </dd>
        <dt>stored</dt>
        <dd>
          {{ status.counts.sessions }} sessions · {{ status.counts.messages }} turns
        </dd>
      </dl>
      <p v-if="!status.hasApiKey" class="warn">
        No OpenRouter API key in config.mjs — nothing can be looked up or spoken.
      </p>
      <button class="ghost" @click="quit">Quit the overlay</button>
    </div>
  </section>
</template>

<style scoped>
.panel {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 12px 12px;
}

.group {
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}

.group:last-child {
  border-bottom: 0;
}

.group__label {
  display: block;
  margin-bottom: 6px;
  color: var(--muted);
  font-size: 10.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  max-width: 20rem;
}

.select__chevron {
  color: var(--muted);
}

:deep(.select__content) {
  z-index: 60;
  max-height: 40vh;
  overflow: hidden;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: 0 20px 50px rgb(0 0 0 / 45%);
}

:deep(.select__viewport) {
  max-height: 40vh;
  padding: 4px;
  overflow-y: auto;
}

:deep(.select__item) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
  border-radius: var(--radius);
  font-size: 13px;
  outline: none;
  cursor: pointer;
}

:deep(.select__item[data-highlighted]) {
  background: #262b34;
}

:deep(.select__tick) {
  color: var(--accent);
}

.hint {
  margin: 6px 0 0;
  color: var(--faint);
  font-size: 12px;
}

.toggles {
  margin: 0;
  padding: 0;
  list-style: none;
}

.toggles__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 5px 0;
}

.toggles__text {
  display: flex;
  flex-direction: column;
}

.toggles__label {
  font-size: 13.5px;
}

.toggles__hint {
  color: var(--muted);
  font-size: 12px;
}

.switch {
  display: flex;
  flex: none;
  align-items: center;
  width: 36px;
  height: 20px;
  padding: 2px;
  background: var(--field);
  border: 1px solid var(--line);
  border-radius: 999px;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}

.switch[data-state='checked'] {
  background: #2b3d5f;
  border-color: #3d5a8f;
}

.switch__thumb {
  display: block;
  width: 14px;
  height: 14px;
  background: var(--muted);
  border-radius: 50%;
  transition:
    transform 0.15s ease,
    background-color 0.15s ease;
}

.switch[data-state='checked'] .switch__thumb {
  background: var(--accent);
  transform: translateX(16px);
}

.facts {
  display: grid;
  grid-template-columns: 5rem 1fr;
  gap: 3px 10px;
  margin: 0;
  font-size: 12.5px;
}

.facts dt {
  color: var(--muted);
}

.facts dd {
  margin: 0;
  color: var(--text);
  word-break: break-word;
}

.facts__path {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--faint) !important;
}

.warn {
  margin: 8px 0 0;
  color: var(--warn);
  font-size: 12px;
}

.ghost {
  margin-top: 10px;
  min-height: 28px;
  padding: 0 10px;
  color: var(--muted);
  background: transparent;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.ghost:hover {
  color: var(--text);
  border-color: #454e5e;
}
</style>
