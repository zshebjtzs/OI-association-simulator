# OI 协会模拟器

一款以中国信息学竞赛生态为背景的长期经营模拟游戏。

项目从一个刚刚成立的 OI 协会出发，围绕竞赛组织、人才培养、资源调度与外部环境变化展开。玩家负责协会层面的组织与经营决策，通过筹备赛事、推进时间、处理赛后结果，逐步建立可持续运转的竞赛生态。

## 当前状态

- **阶段：** M3.15 国家队培养与 IOI 派队闭环已完成；下一阶段为 M3.16 考点运营与区域组织能力深化
- **前端：** Vue 3 + TypeScript + Vite
- **桌面端：** Tauri 2（Windows 优先）
- **运行原则：** 离线优先；Web 与桌面端共享前端和游戏核心
- **当前可玩流程：** 新生协会开局 → CSP-J/S、NOIP 与分省省选 → NOI 正式赛 / 夏令营体验赛 → 国家集训队 → WC → 后续训练与国家队选拔 → IOI 派队与结果归档 → 人员排班、资源与考点分配 → 月度推进 → 赛事执行 → 赛后结果与资格更新 → 财务结算
- **存档：** SaveFile v29；Web 端使用 LocalStorage 自动保存、手动保存和读取
- **开局引导：** 可跳过背景介绍；新游戏提供可中止的首次经营引导，进度按存档保存
- **帮助中心：** 工作台提供常驻入口，可回看开局、经营模块、事件、时间推进与赛事复盘说明
- **赛季日历：** 展示核心 OI 赛历与下一赛季预览；CSP-J/S、NOIP、省选已接入赛事经营实例；NOI 正式赛与夏令营体验赛已分别接入独立实例和日历节点；两者共用命题项目，但独立管理报名、排班、考点、执行与报告
- **省级组织与考点：** 可建立省级组织与省特派员档案，登记地市承办考点，并按 CSP 初赛、CSP 复赛、NOIP、省选、NOI 正式赛和夏令营体验赛的组织规则分配赛事机位；两场国家赛事分别维护考点方案；国家队周期绑定上一赛季 NOI 正式赛，体验路线不进入国家队；省选实例只能使用所属省份的考点；网络/设备可靠性暂作档案记录，不直接转化为事故概率。
- **选手与资格：** 维护选手学段、省份归属与赛事结果；CSP-J/S 分阶段报名，NOIP、省选、NOI 正式赛与夏令营体验赛实例报名分别管理；正式 NOI 承接省选正式资格，夏令营承接省选体验强表现；国家集训队只接收 NOI 正式参赛的高中选手；报名冻结身份和资格证据
- **质量保障：** TypeScript strict、ESLint、Prettier、Vitest、GitHub Actions

当前首发场景中的资金、人员属性、容量与命题规则属于原型参数，仍需通过实际游玩测试校准。赛事收入目前由玩家录入实际结果，不会根据报名规模或赛事级别虚构收入。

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

- `src/core/domain`：平台无关的游戏规则、状态与领域计算。
- `src/core/application`：Commands、Queries、任务执行与场景初始化。
- `src/core/persistence`：SaveFile v29、校验、迁移与存档接口。
- `src/adapters/web`：浏览器 LocalStorage 存档适配器。
- `src/data`：赛事定义与首发场景数据。
- `src/App.vue`：Vue 经营工作台；通过 application Commands 与核心交互。
- `src-tauri`：桌面平台壳与原生能力。
- `docs/architecture`：架构决策与工程规范。

不要在 UI 中实现游戏规则，也不要让游戏核心直接访问 Vue、DOM、浏览器存储或 Tauri API。具体业务模块按 Vertical Slice 逐步引入，不预先创建空壳系统。

## GitHub 工作流

- 功能开发从独立分支开始，通过 Pull Request 交付。
- PR 更新时自动运行快速 Web 检查：类型检查、Lint、单元测试和 Pages 生产构建。
- Windows/Tauri 构建与日常 CI 分离，不会随每次提交自动执行。
- 准备合并前，在 Actions → Windows desktop validation → Run workflow 中选择待合并的 PR 分支，手动执行一次 Windows 桌面验收。
- Windows 验收会缓存 npm 下载内容、Cargo 依赖和 Rust 编译产物；同一依赖与工具链下的后续构建可复用缓存。
- Windows 验收通过后再合并；若桌面构建失败，针对失败项修复后重新触发，不需要重跑已通过的 Web 检查。
- 合并到 main 后触发 GitHub Pages 部署工作流。

首次启用 Pages 时，在仓库 Settings → Pages → Build and deployment 中将 Source 设为 GitHub Actions。

## 设计与实施记录

- [实施架构](docs/architecture/implementation-architecture.md)
- [实施总览 Issue #20](https://github.com/zshebjtzs/OI-association-simulator/issues/20)
- [首条完整 Vertical Slice 验收 Issue #31](https://github.com/zshebjtzs/OI-association-simulator/issues/31)
- [MVP 核心范围 Issue #15](https://github.com/zshebjtzs/OI-association-simulator/issues/15)
- [UI 信息架构 Issue #16](https://github.com/zshebjtzs/OI-association-simulator/issues/16)


## M3.14 交付记录（2026-12-12）

- [PR #87](https://github.com/zshebjtzs/OI-association-simulator/pull/87) 已 squash merge，提交 `60e72a6be6b8f3d9f5b4800daf1e809e273dda1f`。
- NOI 正式赛与 NOI 夏令营体验赛分别建立赛事实例，固定在赛季次年 7 月；两场赛事共用同一 NOI 命题项目，需求预测、报名、人员排班、考点方案、执行状态和赛后报告独立。
- 正式 NOI 仅接受同赛季省选正式资格的高中生；夏令营仅接受同赛季省选体验强表现的初中生。夏令营结果仅记录参赛，不生成正式 NOI 或国家队资格。
- 两场赛事通过共享命题项目复用共同资源预留；预留在两场赛事都完成执行后统一履约。人员排班和考点仍独立核算。
- 复用现有报名台账与结果结构，无新增持久化字段；SaveFile 维持 v28。
- PR CI Run [#48983698026](https://github.com/zshebjtzs/OI-association-simulator/actions/runs/48983698026)：35/35 Vitest 测试文件、219/219 测试通过，TypeScript、ESLint 和 Pages Build 全部通过。
- 合并后 main CI Run [#48984021424](https://github.com/zshebjtzs/OI-association-simulator/actions/runs/48984021424)：success；GitHub Pages Deploy Run [#48984021569](https://github.com/zshebjtzs/OI-association-simulator/actions/runs/48984021569)：success。
- Tauri 桌面专项验收继续暂缓。


## M3.15 交付记录（2026-12-12）

- [Issue #88](https://github.com/zshebjtzs/OI-association-simulator/issues/88) 已随 [PR #89](https://github.com/zshebjtzs/OI-association-simulator/pull/89) 完成并关闭；PR 已 squash merge，提交 `e738ac1f2c372b3b46f02d2c49c6ee47128b7af1`。
- 新增独立国家队培养周期，归属来源 NOI 之后的下一 OI 赛季，并绑定上一赛季已完成 NOI 正式赛实例与赛后报告。
- 玩家从来源 NOI 正式报名且已录入正式参赛结果的高中选手中明确选择国家集训队；NOI 夏令营体验选手和体验结果不能进入国家队路线。
- WC 固定在周期所属 IOI 赛季次年 1 月，逐名记录集训队成员出席；只有出席者可以进入后续训练完成名单。
- 后续训练完成后，由玩家明确选拔最终国家队；训练与选拔必须在 IOI 派队前完成。
- IOI 在次年 6—8 月选择具体月份；派队时冻结独立成员快照，成员与最终国家队名单一致；结果逐名录入实际奖项并归档。
- “约 50 人 / 通常 4 人”不转化为硬编码名额；不自动排名、不引入分数线、积分、选拔权重、训练质量换算或 IOI 表现预测。
- SaveFile v29；v28 → v29 仅新增空国家队周期，不推断历史候选、WC 出席、训练、选拔、IOI 派队或奖项。
- PR CI Run [#48997162205](https://github.com/zshebjtzs/OI-association-simulator/actions/runs/48997162205)：36/36 Vitest 测试文件、223/223 测试通过；TypeScript、ESLint 和 Pages Build 全部通过。
- 合并后 main CI Run [#48997311019](https://github.com/zshebjtzs/OI-association-simulator/actions/runs/48997311019) 与 GitHub Pages Deploy Run [#48997311035](https://github.com/zshebjtzs/OI-association-simulator/actions/runs/48997311035) 均 success。
- Tauri 桌面专项验收继续暂缓。
