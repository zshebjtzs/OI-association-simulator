<script setup lang="ts">
import { computed, ref } from 'vue';
import { HELP_TOPICS, type HelpSection, type HelpTopicId } from '../data/help-topics';

const emit = defineEmits<{
  close: [];
  navigate: [section: HelpSection];
}>();

const firstHelpTopic = HELP_TOPICS[0];
if (!firstHelpTopic) throw new Error('Help topic catalog must not be empty.');

const activeTopicId = ref<HelpTopicId>('getting-started');
const activeTopic = computed(() => HELP_TOPICS.find((topic) => topic.id === activeTopicId.value) ?? firstHelpTopic);

function navigateToTopicSection(): void {
  const section = activeTopic.value.section;
  if (!section) return;
  emit('navigate', section);
  emit('close');
}
</script>

<template>
  <div class="help-overlay" role="presentation" @click.self="emit('close')" @keydown.esc="emit('close')" tabindex="-1">
    <section class="help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
      <header class="help-header">
        <div>
          <span class="eyebrow">ASSOCIATION GUIDE / REFERENCE</span>
          <h2 id="help-title">帮助中心</h2>
          <p>查阅当前版本已经实现的经营系统与操作说明。</p>
        </div>
        <button class="help-close" type="button" aria-label="关闭帮助中心" @click="emit('close')">×</button>
      </header>

      <div class="help-layout">
        <nav class="help-topic-nav" aria-label="帮助主题">
          <button
            v-for="topic in HELP_TOPICS"
            :key="topic.id"
            type="button"
            :class="['help-topic-button', { active: activeTopicId === topic.id }]"
            :aria-current="activeTopicId === topic.id ? 'page' : undefined"
            @click="activeTopicId = topic.id"
          >
            <span>{{ topic.title }}</span>
            <small>{{ topic.category }}</small>
          </button>
        </nav>

        <article class="help-article">
          <span class="eyebrow">{{ activeTopic.kicker }}</span>
          <h3>{{ activeTopic.title }}</h3>
          <p class="help-summary">{{ activeTopic.summary }}</p>
          <div class="help-copy">
            <p v-for="(paragraph, index) in activeTopic.paragraphs" :key="index">{{ paragraph }}</p>
          </div>
          <div class="help-points">
            <h4>要点</h4>
            <ul>
              <li v-for="(bullet, index) in activeTopic.bullets" :key="index">{{ bullet }}</li>
            </ul>
          </div>
          <div v-if="activeTopic.section" class="help-topic-action">
            <span>需要实际操作？</span>
            <button class="button button-secondary" type="button" @click="navigateToTopicSection">前往对应模块 <span>→</span></button>
          </div>
        </article>
      </div>

      <footer class="help-footer">
        <span>说明仅覆盖当前已交付功能；未实现的规划不会作为现有能力展示。</span>
        <button class="button button-secondary" type="button" @click="emit('close')">关闭</button>
      </footer>
    </section>
  </div>
</template>
