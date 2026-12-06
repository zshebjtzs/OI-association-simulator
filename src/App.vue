<script setup lang="ts">
const projectFacts = [
  { label: '产品方向', value: '长期经营模拟' },
  { label: '运行方式', value: '离线优先' },
  { label: '首发平台', value: 'Web · Windows' },
] as const;

const foundation = [
  'Vue 3 + TypeScript',
  'Vite 工程与构建链',
  'Tauri 2 桌面壳',
  '自动化质量检查',
] as const;
</script>

<template>
  <main class="shell">
    <div class="ambient ambient--top" aria-hidden="true"></div>
    <div class="ambient ambient--bottom" aria-hidden="true"></div>

    <header class="topbar">
      <a class="brand" href="#" aria-label="OI 协会模拟器首页">
        <span class="brand-mark" aria-hidden="true">OI</span>
        <span class="brand-name">ASSOCIATION SIMULATOR</span>
      </a>
      <span class="build-label"><span class="status-dot"></span> DEVELOPMENT BUILD</span>
    </header>

    <section class="hero" aria-labelledby="hero-title">
      <div class="eyebrow"><span class="eyebrow-line"></span> REBUILD THE ECOSYSTEM</div>
      <h1 id="hero-title">重建竞赛生态，<br /><span>从这里开始。</span></h1>
      <p class="hero-copy">
        一个关于组织、资源、人才与竞赛的长期经营模拟项目。
        你将接手一个刚刚成立的 OI 协会，在变化的环境中重建竞赛体系。
      </p>
      <div class="hero-meta">
        <span>PROJECT INITIALIZATION</span>
        <span class="meta-divider"></span>
        <span>VERSION 0.1.0</span>
      </div>
    </section>

    <section class="overview" aria-label="项目概览">
      <div class="section-heading">
        <span class="section-index">01 / OVERVIEW</span>
        <span class="section-caption">PROJECT PARAMETERS</span>
      </div>
      <div class="fact-grid">
        <article v-for="fact in projectFacts" :key="fact.label" class="fact-card">
          <span class="fact-label">{{ fact.label }}</span>
          <strong>{{ fact.value }}</strong>
        </article>
      </div>
    </section>

    <section class="foundation" aria-label="工程基础">
      <div class="section-heading">
        <span class="section-index">02 / FOUNDATION</span>
        <span class="section-caption">MILESTONE M0</span>
      </div>
      <div class="foundation-panel">
        <div class="foundation-intro">
          <span class="panel-kicker">ENGINEERING BASELINE</span>
          <h2>工程底座正在建立</h2>
          <p>首个开发阶段聚焦于稳定、可测试、可跨平台复用的基础工程。</p>
        </div>
        <ul class="foundation-list">
          <li v-for="item in foundation" :key="item">
            <span class="check-mark" aria-hidden="true">✓</span>
            {{ item }}
          </li>
        </ul>
      </div>
    </section>

    <footer class="footer">
      <span>OI ASSOCIATION SIMULATOR</span>
      <span>BUILT FOR THE LONG RUN <span class="footer-star">✳</span></span>
    </footer>
  </main>
</template>
