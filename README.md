# OI 协会模拟器

一款以中国信息学竞赛生态为背景的长期经营模拟游戏。

项目从一个刚刚成立的 OI 协会出发，围绕竞赛组织、人才培养、资源调度与外部环境变化展开。当前仓库处于初版工程搭建阶段，产品设计记录与工程实现分开维护。

## 当前状态

- **阶段：** M0 — 工程初始化
- **前端：** Vue 3 + TypeScript + Vite
- **桌面端：** Tauri 2（Windows 优先）
- **运行原则：** 离线优先；Web 与桌面端共享前端和游戏核心
- **质量保障：** TypeScript strict、ESLint、Prettier、Vitest、GitHub Actions

## 环境要求

- Node.js 22.18 或更高的 22.x 版本
- npm（随 Node.js 安装）
- Windows 桌面开发另需 Rust stable、Microsoft C++ Build Tools（Desktop development with C++）和 Microsoft Edge WebView2 Runtime

Tauri Windows 环境要求见 [官方 Prerequisites](https://v2.tauri.app/start/prerequisites/)。

## 开始开发

    npm install
    npm run dev

默认开发地址为 http://127.0.0.1:1420。

## 常用命令

| 命令 | 作用 |
|---|---|
| npm run dev | 启动 Web 开发服务器 |
| npm run build | 类型检查并构建通用 Web / Tauri 资源 |
| npm run build:pages | 按 GitHub Pages 仓库子路径构建 |
| npm run preview | 本地预览生产构建 |
| npm run typecheck | TypeScript / Vue 类型检查 |
| npm run lint | ESLint 检查 |
| npm run format:check | Prettier 格式检查 |
| npm run test | 运行单元测试 |
| npm run check | 执行类型、Lint 和测试检查 |
| npm run tauri:dev | 启动 Tauri 桌面开发环境 |
| npm run tauri:build | 构建 Tauri 桌面发行产物 |

## 工程边界

- src/core：平台无关的游戏核心；不得依赖 Vue、DOM 或 Tauri。
- src/ui：Vue 展示与交互层。
- src-tauri：桌面平台壳与原生能力。
- src/data：后续加入的数据驱动内容定义。
- docs/architecture：架构决策与工程规范。

不要在 UI 中实现游戏规则，也不要让游戏核心直接访问平台 API。具体业务模块按 Vertical Slice 逐步引入，不预先创建空壳系统。

## GitHub 工作流

- 功能开发从独立分支开始，通过 Pull Request 交付。
- PR 更新时自动运行快速 Web 检查：类型检查、Lint、单元测试和 Pages 生产构建。
- Windows/Tauri 构建与日常 CI 分离，不会随每次提交自动执行。
- 准备合并前，在 Actions → Windows desktop validation → Run workflow 中选择待合并的 PR 分支，手动执行一次 Windows 桌面验收。
- Windows 验收会缓存 npm 下载内容、Cargo 依赖和 Rust 编译产物；同一依赖与工具链下的后续构建可复用缓存。
- Windows 验收通过后再合并；若桌面构建失败，针对失败项修复后重新触发，不需要重跑已通过的 Web 检查。
- 合并到 main 后触发 GitHub Pages 部署工作流。

首次启用 Pages 时，在仓库 Settings → Pages → Build and deployment 中将 Source 设为 GitHub Actions。

## 设计文档

- [实施架构](docs/architecture/implementation-architecture.md)
- [实施总览 Issue #20](https://github.com/zshebjtzs/OI-association-simulator/issues/20)
- [M0 Issue #21](https://github.com/zshebjtzs/OI-association-simulator/issues/21)
