# Implementation Architecture

> Status: Adopted implementation baseline
> Scope: Initial implementation (MVP)
> Source of truth: Product/design Issues #8–#19. This document translates confirmed decisions into engineering constraints; it does not replace those design records.

## 1. Engineering decisions

| Concern | Decision |
|---|---|
| Language | TypeScript |
| UI | Vue 3 |
| Build | Vite |
| Desktop shell | Tauri 2 |
| Web release | GitHub Pages |
| Desktop release | GitHub Releases (Windows first) |
| Runtime model | Offline-first; no server required |
| Core architecture | Platform-independent domain core |
| State mutation | Pure domain operations behind application Commands |
| Content definitions | Typed data definitions; complex behavior in TypeScript handlers |
| Development strategy | Vertical Slice delivery, starting with a complete playable business flow |

The three implementation choices are adopted:
1. Pure functions + Command boundary + aggregated GameState.
2. Typed data definitions for ordinary content; TypeScript handlers for complex behavior.
3. Vertical Slice delivery rather than building disconnected system shells.

Do not add Pinia, Vue Router, a database, a plugin framework, or other architectural dependencies without a concrete requirement. Vue may use local composables/reactivity as a presentation mechanism; it must not become the authoritative game-state owner.

## 2. Layer boundaries

### Domain (src/core/domain)
Owns game rules, invariants, domain types, deterministic calculations, and state transitions. It must not import Vue, DOM APIs, browser storage APIs, Tauri APIs, or UI modules.

### Application (src/core/application)
Owns use cases and orchestration. Commands validate player operations and coordinate domain functions. Queries expose read-only projections. The application layer may depend on domain modules, but domain modules must not depend on application or UI.

### Infrastructure and adapters (src/adapters and persistence implementations)
Implements platform capabilities such as persistence. Browser and Tauri implementations conform to shared interfaces. Platform-specific code must not leak into the domain core.

### UI (src/ui)
Owns pages, components, navigation, interaction state, and rendering. UI submits commands and reads query results; it must not mutate GameState directly or reimplement game rules.

### Static definitions (src/data)
Contains validated definitions for competitions, events, staff templates, scenarios, and other ordinary content. Definitions are data, not executable game state. Complex conditional behavior belongs in typed handlers registered by the relevant domain system.

## 3. Proposed source layout

    src/
      core/
        domain/
          shared/
          time/
          association/
          finance/
          resources/
          organization/
          competition/
          contest/
          problem-setting/
          event/
          evaluation/
          progression/
          history/
        application/
          commands/
          queries/
          engine/
        persistence/
          save-file.ts
          save-validation.ts
          migrations/
      adapters/
        web/
        desktop/
      ui/
        components/
        layouts/
        views/
        composables/
        navigation/
      data/
        competitions/
        events/
        staff/
        scenarios/
      main.ts
    src-tauri/
    tests/
      unit/
      integration/
      fixtures/
    docs/
      architecture/
      development/

This is a target organization, not a requirement to create empty directories in advance. Add a module when its first vertical slice needs it. Keep files cohesive and avoid giant catch-all files.

## 4. GameState ownership and mutation

GameState is the authoritative, platform-independent representation of one running game. It aggregates domain-owned sub-states; it is not a bag of UI data.

Conceptual shape (the exact fields are defined incrementally by domain issues):

    interface GameState {
      meta: GameMeta;
      time: GameTimeState;
      association: AssociationState;
      finance: FinanceState;
      resources: ResourcesState;
      organization: OrganizationState;
      competition: CompetitionState;
      contests: ContestState;
      events: EventState;
      progression: ProgressionState;
      history: HistoryState;
      tutorial: TutorialState;
    }

Rules:
- Domain operations receive relevant state and explicit inputs, then return a result and updated state (or a typed failure).
- No UI component directly mutates GameState.
- Commands are the supported mutation boundary for player actions.
- Queries return read-only views/projections.
- Derived values should be recomputed unless persistence or historical consistency gives a documented reason to store them.
- Temporary UI state (selected tab, open panel, filters) is not part of GameState.
- Do not introduce Event Sourcing or a generic entity framework for the MVP.

A command should be explicit and typed. Avoid an untyped string command bus. Command payloads must be defined per command and validated at runtime where data can originate outside trusted code.

## 5. Deterministic randomness

All gameplay randomness must go through an injected, serializable RNG abstraction. Domain code must not call Math.random() directly.

The RNG state (algorithm identifier, seed, and state/cursor as required by the chosen implementation) is part of the persisted game state. Tests must be able to inject a deterministic sequence or fixed seed.

Determinism target: same initial state, same command sequence, same definitions, and same RNG state produce the same domain results. Do not promise cross-version bit-for-bit replay unless the RNG algorithm and version are explicitly preserved.

## 6. Persistence contract

Use a versioned, platform-independent save envelope:

    interface SaveFile {
      schemaVersion: number;
      savedAt: string;
      gameState: GameState;
    }

The concrete schema may evolve, but:
- Serialization must contain plain data only (no functions, class instances, Vue proxies, DOM objects, or platform handles).
- Validate structure and invariants before accepting a save.
- Identify unsupported versions and corrupted data without silently overwriting them.
- Migrations are explicit, ordered, and independently tested.
- Web and desktop share the same serialized format and validation/migration logic.
- Storage mechanics live behind an adapter; the domain core does not know whether bytes are stored in browser storage or a desktop file.
- Web currently uses `LocalStorageSaveRepository` in `src/adapters/web`; it delegates serialization, schema validation, and migration to the shared SaveFile v26 implementation. The adapter does not own game rules. The Tauri-specific file adapter remains a separate platform task and must reuse the same SaveFile contract.
- A save/load round trip must preserve all gameplay-relevant state, including RNG and in-progress monthly resolution context.

MVP storage adapters: choose the simplest reliable offline browser implementation and Tauri file implementation when their respective slices are implemented. Do not couple the save schema to either storage technology.

## 7. Monthly resolution and recovery

The time engine follows design Issue #13: player-triggered, one-month-at-a-time progression; resolve the current month before changing the month; allow planned work across future months; support player-decision interruptions and recovery.

Monthly resolution must be resumable and idempotent:
- Persist the resolution phase/context and completed task identifiers.
- Each task has a stable identity and an explicit status.
- A completed task must not execute again after save/load or interruption.
- Business failures become domain outcomes (fallback, degraded execution, delay, cancellation, or incomplete result); they must not automatically deadlock the whole month.
- Only unsafe engine/program errors pause for recovery.
- Dynamic events may be raised during resolution; player-facing decisions suspend and later resume the same resolution.
- The scheduler coordinates dependencies; business modules own their own fallback behavior and consequences.

Do not implement a generic workflow platform. Start with the smallest scheduler that satisfies the defined monthly lifecycle and recovery tests.

## 8. Data-driven content and event extension

Ordinary definitions are typed data validated at load/initialization time. Complex behavior uses explicit TypeScript handlers registered through narrow registries.

For events, keep distinct:
- Internal domain notifications (not automatically shown to the player).
- Player-facing events requiring attention or a decision.
- Tutorial prompts, which may be triggered by context but remain a separate concern.

Do not make every internal notification a modal. Keep event lifecycle and pending decisions serializable.

## 9. Testing requirements

Required from the beginning:
- Unit tests for domain calculations and invariants.
- Integration tests across application commands and domain modules.
- Save/load round-trip and invalid-save tests.
- Deterministic RNG tests.
- Monthly interruption/resume tests proving no duplicate side effects.
- Qualification and eligibility boundary tests.
- Vertical-slice tests covering the full player journey as each slice is added.

Tests should assert causal behavior, not only snapshots of implementation details.

## 10. Delivery strategy

Build in vertical slices. Each implementation issue must specify:
- Goal and user-visible result.
- Included and excluded scope.
- Dependencies.
- Files/modules expected to change (allow justified additions).
- Public types/interfaces and invariants.
- Failure and recovery behavior.
- Unit/integration tests.
- Acceptance criteria that can be verified.

Initial engineering sequence:
1. M0 — repository/toolchain/CI scaffold.
2. M1 — GameState, command/query boundary, RNG, versioned save contract.
3. M2 — monthly time engine and resumable resolution.
4. Then integrate the first business vertical slice: basic association resources/staff → OI competition preparation → problem setting/verification → monthly execution → evaluation/report → save/load.

The exact order and scope of later slices must remain consistent with product MVP Issue #15 and the confirmed system design Issues. Do not silently implement unconfirmed gameplay formulas.

## 11. Architecture review checklist

Before merging a feature:
- Does domain code remain platform- and UI-independent?
- Are state changes explicit and validated?
- Is randomness injected and reproducible?
- Can all persistent state be serialized and restored?
- Are time-driven effects safe to resume without duplication?
- Are ordinary content definitions data-driven where appropriate?
- Does the feature create a meaningful player decision and explain its outcome?
- Does it respect the organizational resilience and anti-dominant-strategy principles in Issues #9 and #18?


## 12. Contest resource requirements

Contest definitions declare abstract resource requirements by category (`personnel`, `equipment`, `venue`). A contest instance freezes these requirements in its definition snapshot so later template changes cannot rewrite an existing contest's preparation contract.

Resource pools remain independently managed in `ResourcesState`. Players reserve capacity for a planned contest through resource commands. A requirement may be covered by reservations from multiple pools of the same category; released reservations and reservations from other categories do not count.

At execution time, the contest domain compares the frozen requirements with active reservations:
- Fully covered requirements allow the existing contest simulation to proceed.
- Any shortfall creates a normal `not-held` business result with `resources-not-ready`; it must not pause the monthly engine.
- The postmortem records required, reserved, and missing abstract units by category.
- Reservations are released for `not-held` outcomes and fulfilled for completed/degraded outcomes.

Capacity units are abstract, configurable game parameters. They do not claim a direct conversion to real staff headcount, computers, seats, or venue size. The first NOIP values are prototype defaults, not final balance rules.

Save schema v13 adds `resourceRequirements` to contest definition snapshots. The v12 → v13 migration assigns an empty list to historical snapshots rather than inferring past demand.

## 13. Monthly resource capacity

Resource pools retain a base capacity used by months without an explicit override. A monthly capacity override changes the available abstract units for exactly one game month; zero means the pool is unavailable for that month. The domain exposes one capacity lookup function, and reservations, capacity changes, and resource-state validation all use that result.

Capacity is shared by all non-released reservations for the same pool and month. A capacity update that would make existing reservations exceed supply is rejected. Players may configure the current or a future month, but cannot rewrite a past month. This is a manually configured supply model, not a staffing, equipment-maintenance, or venue-network simulation.

The existing personnel profile only describes problem-setting skill and stability, so it is not a valid source for deriving contest-service capacity. Personnel scheduling and role availability require a separate model and implementation slice.

Save schema v14 adds an empty `capacityOverrides` list to v13 resource state. The v13 → v14 migration preserves existing pools and reservations without inferring historical monthly supply.

## 14. Personnel service capacity

Personnel problem-setting skill and stability remain dedicated to the problem-setting subsystem. Contest-service capacity is stored in a separate organization profile keyed by personnel ID; it is never inferred from those attributes or from roster size. New and migrated historical members begin with zero declared contest-service capacity until configured.

Each member may have one monthly availability override. A missing override uses the member's base contest-service capacity; zero means unavailable for that month. Overrides cannot exceed the member's base capacity, and past game months cannot be rewritten. The organization-level supply query returns both the total and a per-member breakdown, making the calculation deterministic and auditable.

Save schema v15 adds zero-capacity service profiles for v14 personnel and an empty monthly availability list. Historical problem-setting snapshots and member attributes remain unchanged. This slice establishes a trustworthy personnel supply ledger; it does not yet synchronize the result into personnel resource pools or reservations. That integration is a separate follow-up slice.

## 15. Personnel supply integration with resource pools

Personnel resource pools support two supply modes. `manual` preserves configured pool capacities and is the migration default for existing saves. `organization` constrains the sum of all personnel pools in a month by the organization’s declared personnel service capacity. The effective aggregate personnel capacity is the minimum of configured personnel-pool capacity and organization supply; each individual pool still independently constrains reservations. Equipment and venue pools are unaffected.

All non-released personnel reservations across all personnel pools count against the same monthly organizational supply. Switching to organization mode, changing a personnel pool’s monthly capacity, or reducing a member’s base/monthly service capacity must not invalidate existing reservations. Such changes are rejected when they would create a shortfall. Save schema v16 adds the supply mode; v15 saves migrate to `manual` so historical reservations retain their prior semantics.


## 16. Contest registration demand and participation

Contest definitions declare validated expected registration demand and a maximum absolute variation. The rules are frozen in each contest instance. Execution samples an inclusive integer within the configured range using the persisted game RNG; a zero-width range consumes no draw. Postmortem reports distinguish expected demand, the permitted range, and actual registrations. A `not-held` contest records only an estimate and never fabricates an actual count.

Participation is not a proxy for quality, finance, venue capacity, or abstract resource-pool units. The existing organization-experience `scale` remains an independent abstract parameter in this slice; it is not silently reinterpreted as participant count without a calibrated relationship.

Save schema v17 adds demand rules to contest snapshots and participation results to reports. The v16 → v17 migration assigns neutral zero-demand compatibility rules and marks historical report counts as `historical-unavailable` with a null registered count. Historical participation is never inferred or resampled.


## 17. Personnel roles and contest staffing

Personnel contest-service qualifications are stored independently from problem-setting skill/stability and from monthly service capacity. The closed role set is event coordinator, judge, technical support, and venue support. New and migrated members start with no contest-role qualifications; no role is inferred from legacy attributes.

A planned contest instance stores explicit staffing assignments by member, role, abstract service units, and assignment timestamp. The same member may cover multiple roles only when separately qualified; a member/role pair is unique within one contest. Planned assignments across all contests in the same game month share that member's declared monthly service capacity. Reassigning a member/role replaces its units atomically; removing an assignment frees the units. Role changes and capacity reductions are rejected if they would invalidate planned assignments, including future-month assignments.

Assignments remain attached to completed, degraded, or not-held contest instances as historical records. Historical assignments do not consume current/future monthly capacity and are not revalidated against a member's current role qualifications. This slice does not yet define minimum staffing requirements per contest, convert participant counts into staffing demand, or translate staffing units into payroll/real-world hours.

Save schema v18 adds empty role profiles for existing personnel and empty staffing assignment lists for existing contest instances. The v17 → v18 migration does not infer historical qualifications or staffing.



## 18. Contest resource usage and operating-cost accounting

Each contest definition declares validated operating-cost rates, and each contest instance freezes those rates with the other definition rules. The first cost model is intentionally narrow: fixed event cost, per-registered-participant cost, per-personnel-service-unit cost, and per-reserved equipment/venue unit cost. The initial NOIP rates are neutral zero values until balance testing supplies evidence for calibration; these are game-currency parameters, not claims about real-world prices.

For completed or degraded contests, the postmortem records actual registered participants, reserved resource units by category, assigned personnel service units, and a transparent cost breakdown. Personnel assignments are the detailed service-cost basis; personnel resource-pool reservations remain the capacity/readiness ledger and are not charged a second time. Equipment and venue costs use fulfilled reservation units. Cost calculation is deterministic and does not consume RNG.

A not-held contest has no actual participation, resource usage, or operating cost. Existing reports migrated from v18 or earlier receive an explicit historical-unavailable marker with neutral values; historical usage and costs are never inferred.

The report's calculated operating cost is a required component of the eventual contest direct-cost settlement. The financial ledger still records one aggregate direct-cost amount; this slice does not create a second cash transaction for the same resource cost. Monthly fixed maintenance charges, unpaid liabilities, debt, bankruptcy, and resource suspension are deliberately deferred until insufficient-cash behavior is designed.

Save schema v19 adds frozen operating-cost rules and resource-usage report data. The v18 → v19 migration assigns neutral rates and marks all historical resource usage as unavailable.


## M3.2.16 — Resource operating costs and maintenance

- Equipment and venue pools may define a non-negative monthly maintenance cost per configured capacity unit. Personnel service remains charged through contest staffing assignments, avoiding duplicate personnel costs.
- At the start of each monthly resolution, the engine freezes the current month's pool capacities and maintenance rates, then pays as much as the available cash balance permits. Payment is recorded as a dedicated finance-ledger transaction.
- Underfunded maintenance creates no debt and never makes cash negative. The unpaid share reduces equipment and venue operational capacity proportionally, with a 50% floor. Existing reservations are grandfathered; reduced capacity constrains only additional reservations.
- The next month is assessed independently. Full payment restores capacity to 100%. Historical assessments remain immutable snapshots.
- SaveFile v20 migrates v19 pools with a zero maintenance rate and an empty assessment history. No historical costs or outcomes are inferred.
- SaveFile v21 also migrates v20 saves by adding an empty event state. No historical events, decisions, or trigger history are inferred.
- SaveFile v22 adds per-save tutorial state. The v21 → v22 migration marks existing saves as dismissed so an upgrade does not unexpectedly launch first-run onboarding.
- Maintenance is an operating constraint, not a contest-quality score; it does not directly alter quality, experience, or external recognition.

## M3.2.17 — Integrated contest business feedback

- The application query layer builds a read-only business-feedback view from the persisted contest report, frozen contest definition, staffing assignments, resource usage, finance ledger, and monthly maintenance assessment.
- Contest quality remains a multi-dimensional assessment. Participation variance, resource coverage, staffing deployment, execution incidents, contest cash flow, and monthly maintenance remain separate operating indicators; they are not collapsed into a universal quality or profitability score.
- The feedback view exposes observed strengths, bottlenecks, and neutral observations with explicit evidence. It does not infer causality from correlation, treat participant count as quality, or treat a positive cash result as proof of a high-quality contest.
- Financial feedback remains unsettled until the report has a matching contest-settlement ledger transaction. Once recorded, the query reflects the actual revenue, direct costs, and net cash flow without duplicating or mutating the report.
- Monthly maintenance is shown as same-month operating context, separate from contest direct costs. This preserves the distinction between recurring resource upkeep and event-level settlement.
- Feedback history can be queried newest-first and filtered by contest definition. Because the view is deterministically derived from existing persisted facts, M3.2.17 does not duplicate report data or require a SaveFile schema migration.


## M3.6 — In-game help center

The help center is a presentation-only reference catalog. Typed topic data lives in `src/data/help-topics.ts`; the Vue component renders the selected topic and may navigate to an existing workspace section. It does not access or mutate `GameState`, invoke application commands, alter tutorial progress, or persist a preference. The topic catalog is tested independently for uniqueness, completeness, and valid navigation targets. The help content must describe shipped behavior and explicit limitations rather than roadmap proposals.


## M3.7 — Season calendar overview

The application query `getSeasonCalendar` derives the active September-to-August season from `GameState.time` and the core calendar template in the time domain. It classifies each entry as past, current, or upcoming, including the multi-month IOI window.

The query exposes a gameplay status only for a real NOIP instance in the active season. All other calendar entries are explicitly marked as calendar-only references; their presence does not imply implemented contest instances, participant eligibility, provincial organization, or settlement behavior. The query is read-only and does not create tasks, consume RNG, mutate state, or require a SaveFile migration.


## M3.8 — Participant identity and eligibility foundation

The participant registry is a separate GameState root. It stores a minimal participant identity (stable ID, name, current school stage) and immutable competition-result records that snapshot the participant's school stage and formal/experience participation type at the time of the result.

Eligibility is a deterministic read-only query over those records. CSP-J and CSP-S remain separate routes: junior-high participants may enter both groups, senior-high participants may enter only CSP-S, and the J route terminates after its semifinal. A senior-high participant reaches formal NOIP eligibility only through an explicit CSP-S semifinal formal-qualification result. A junior-high participant with a CSP-S semifinal first-prize result receives NOIP experience eligibility only. Junior-high strong-performance results from NOIP experience and provincial-selection experience can unlock provincial experience and NOI summer-camp experience respectively; they never become formal eligibility.

The system records adjudicated result categories rather than inventing score thresholds, rankings, quotas, or competitive selection formulas that Issue #19 has not defined. Result records are scoped to the September–August OI season and preserve their participation identity. The registry does not automatically enroll participants, create contest instances, consume RNG, or change the existing abstract contest registration-demand model.

SaveFile v23 adds an empty participant registry to new games and migrates v22 saves with empty participant and result arrays. No historical identities or results are inferred. Full provincial/NOI/national-team/IOI simulation, participant ability and training, quota competition, and province-level exam-center networks remain future work.


## M3.9 — NOIP instance registration and participant identity binding

The participant state now includes an explicit registration ledger. A registration links one participant to one existing NOIP contest instance and snapshots the season, school stage, formal/experience identity, eligibility evidence result, and registration timestamp.

Registration is allowed only while the NOIP instance is planned and before its scheduled month. Eligibility is recalculated against the instance's own season, not merely the current season. The eligibility evidence must be the participant's CSP-S semifinal result for that same season: formal qualification for a senior-high formal entry, or first prize for a junior-high experience entry. Duplicate participant/instance registrations are rejected.

The ledger is a tracked roster, not the aggregate participation-demand model. Existing simulated registered-participant counts remain the total-population estimate and continue to drive existing report/cost behavior; this milestone does not silently replace them with the tracked roster. No quota, fee, cancellation, score threshold, or rank model is introduced.

SaveFile v24 adds an empty registration ledger to new games and migrates v23 saves by adding an empty array. No historical registrations are inferred. GameState validation cross-checks each registration against a real NOIP instance and its season/scheduled month.


## M3.10 — CSP-J/S stage registration and participant result provenance

ParticipantState now maintains a CSP-J/S stage-registration ledger separate from the existing NOIP instance-registration ledger. Each of the four stages (CSP-J preliminary/semifinal and CSP-S preliminary/semifinal) is tracked independently by participant and OI season.

Registration uses the existing eligibility query:
- CSP-J preliminary is available only to junior-high participants.
- CSP-S preliminary is available to junior-high and senior-high participants.
- A semifinal registration requires the same-season formal qualification result from the corresponding preliminary and cannot cross between J and S.
- Registration is accepted through the scheduled competition month and closes after that month or once a result for the same participant/stage/season has been recorded.
- The registration freezes school stage, formal identity, season, evidence result ID (null for preliminaries), and timestamp.

New CSP-J/S results require the matching stage registration and store its registration ID. Historical results from before this ledger are preserved with a null registration ID during migration; no historical registrations are inferred. The CSP-J route remains terminal after its semifinal and does not unlock NOIP. CSP-S results continue to feed the already-established NOIP formal/experience eligibility rules.

The participant workspace now provides stage-specific registration and roster views, and gates new CSP-J/S result entry on registration. The roster is a tracked subset; it does not replace the existing simulated demand model.

This milestone deliberately does not create CSP-J/S contest instances or introduce demand values, quotas, ranking, cutoffs, resource reservations, finances, problem-setting tasks, or contest quality settlement. Those require separate design and a future end-to-end contest-planning workflow.

SaveFile v25 adds `stageRegistrations` and result `registrationId`. v24 → v25 adds an empty CSP ledger and null provenance to historical results; v23 and earlier migrations flow through the v24 schema first. No historic CSP registrations are invented.


## M3.11 — CSP-J/S contest instances and execution workflow

Four independent contest definitions are registered: CSP-J preliminary/semifinal and CSP-S preliminary/semifinal. The two preliminary definitions share the September calendar entry; the two semifinal definitions share the October entry. Their contest instances, demand snapshots, staffing, resource reservations, execution outcomes and reports remain independent.

CSP instance creation requires a player-entered demand forecast and deviation range. These values are frozen into the existing contest definition snapshot and are used by the existing demand simulation/report pipeline. The tracked CSP participant roster is not used as the total demand estimate. CSP definitions reuse the current generic contest evaluation/risk/cost configuration; no new unverified regional pricing or cost formulas are introduced.

The CSP planning workspace reuses problem-setting projects, verification/correction, staffing assignments, resource reservations, scheduled execution, postmortem reports and the existing financial settlement path. The new-game opening month moves from September to July to provide a real preparation window for the first September CSP preliminary stage; existing saves retain their saved game time.

New CSP stage registration requires a planned instance for the matching stage and season and closes before the scheduled month begins. New CSP results require the corresponding completed/degraded instance and its postmortem report. Each new result stores `contestInstanceId`; GameState validation cross-checks the result against the contest definition, season, final status and report timestamp.

SaveFile v26 adds nullable `contestInstanceId` to participant results. v25 → v26 sets this field to null for historical results; it does not infer past contest instances or retroactively attach old results. Older migrations flow through v25 first.

The season calendar now exposes the two shared CSP calendar entries as supported gameplay and lists the independent J/S instances under each entry. During January–August it also exposes the next September–August season as a separate preview, so preseason CSP/NOIP instances are visible without changing the active in-game season identity.

Not included: provincial organizations/commissioners, city coverage, geographic center allocation, per-center capacity and equipment, real cutoffs/rankings/quota competition, automatic promotion sampling, and detailed regional cost models. The current CSP workflow uses abstract shared resource pools and player-entered total-demand forecasts; it does not claim to simulate the real provincial test-center network.


## M3.12 — Provincial organization and exam-site network

The resource domain now owns a separate regional network ledger. It is not a rename of the abstract equipment/venue resource pools.

- Provincial organizations record province identity, an appointed provincial commissioner, and active/inactive status.
- Long-lived exam-site records belong to one province and one city, identify the host school, supported competition stages, declared workstation capacity, network reliability, equipment reliability, and operational status.
- Contest assignments freeze the province/commissioner, city, host school, supported stage, allocated capacity, declared capacity and reliability metadata at assignment time. This preserves the historical organization context even if the current site record is later maintained.
- CSP-J/S preliminary instances can allocate multiple city sites; semifinal instances can allocate one or more provincial concentration sites; NOIP instances use one primary site per participating province and may add secondary sites.
- A physical site can be shared by separate J/S instances, but each instance has its own capacity allocation. The same site cannot be overbooked across contests in the same scheduled month.
- Assignment changes are allowed only while the contest is planned. Province/site metadata changes are blocked while planned assignments depend on the current snapshot.
- Each site assignment records the expected participant volume allocated to its region; these regional forecasts must sum to the contest's frozen expected demand. The total site capacity must cover the maximum of the frozen demand range.
- Before normal contest execution, the site plan must contain a primary site in each participating province and satisfy the regional distribution and capacity constraints. Failure follows the existing not-held path before participation or risk RNG is consumed.
- Reports retain the allocated sites, their declared capacity and reliability metadata. Reliability values are not yet converted into incident probabilities or quality scores; those formulas require later calibration.
- SaveFile v27 adds an empty regional network. v26 → v27 does not infer provinces, commissioners, schools or historical contest allocations.

Real province/city/school datasets, GIS, automatic site optimization, real costs, quota/ranking rules, and commissioner progression remain outside this milestone.


## M3.13 — Province-scoped provincial selection workflow

Provincial selection is now modeled as a province-scoped contest stage rather than a single nationwide instance. The contest definition ID is derived from the stable provincial organization ID (provincial-selection-<provinceId>); the normal contest-instance uniqueness rule then permits one instance per province and OI season while keeping each province's project, staffing, reservations, site plan, execution report and settlement independent.

Each instance uses the existing provincial-selection calendar entry in March of the season's following calendar year. Demand and deviation are explicit player inputs frozen in the contest snapshot. The participant registry is not used as the total-demand forecast.

Participant records now carry a nullable, player-maintained provinceId. Existing participants can be assigned or updated explicitly; unknown or inactive provinces are rejected. A participant without a province remains valid but cannot enter provincial selection. Registration snapshots province ID/name, school stage, formal/experience identity, same-season NOIP evidence, contest instance and timestamp. Later changes to the participant's current province do not rewrite an existing registration.

Registration rules:
- A senior-high participant requires same-season NOIP formal qualification and is registered as formal.
- A junior-high participant requires same-season NOIP experience strong-performance and is registered as experience.
- The participant's province must match the instance's province. A participant can register for at most one provincial-selection instance in the same OI season.
- Registration is accepted only for a planned instance before its March event month begins, and the province must be active at registration time.

New provincial-selection results require the matching registration, its contest instance in completed/degraded state, and a generated postmortem report. The result stores both registration ID and contest instance ID. Formal candidates may receive formal-qualification/participated outcomes; experience candidates may receive strong-performance/participated outcomes. Only a junior-high experience strong-performance result can unlock NOI summer-camp experience eligibility. A formal NOI qualification continues to require the senior-high formal route; provincial experience never becomes formal eligibility.

The regional network recognizes provincial selection as a supported contest stage. A province-scoped instance can allocate only active exam sites belonging to its own province; site capacity and same-month physical-site conflict checks reuse the M3.12 engine. The regional management UI filters available sites to the instance's province. No cross-province aggregation or automatic geography inference is performed.

SaveFile v28 adds nullable participant province assignments and the provincial-selection registration ledger. v27 → v28 sets all legacy participant provinces to null and adds an empty provincial registration array. It does not infer historical provinces, registrations, or provincial contest-instance links. Earlier save versions normalize through their original schemas before the v28 migration.

This milestone does not implement score thresholds, rankings, quotas, automatic advancement sampling, real province datasets/GIS, NOI or NOI summer-camp contest execution, national-team selection, IOI, or calibrated regional reliability-to-incident formulas. Result categories remain explicit organization-adjudicated facts.


## M3.14 — NOI formal contest and NOI summer-camp experience workflow

NOI and the NOI summer-camp experience event are represented by two separate contest definitions and two separate July calendar entries in the same OI season. Each instance freezes its own player-entered demand forecast, staffing assignments, regional site plan, execution status, postmortem report and settlement path.

Both instances must use the same NOI problem-setting project. The summer-camp instance can only be created after the same-season NOI instance exists and references that same project. This models the shared problem set without duplicating problem-setting work or allowing the experience event to drift onto a different set of problems.

Common resource reservations are associated with the NOI instance and are shared by the two national instances through their shared project and scheduled month. Both instances independently verify the shared reservation coverage. The reservation group remains active while either instance is still planned and is fulfilled/released only after both executions have resolved. Personnel assignments remain independent per event and continue to consume each person's shared monthly service capacity. Exam-site assignments are independent, so each event must have its own sufficient regional site plan.

Participant registration reuses the existing contest-registration ledger; no new persisted fields are introduced and SaveFile remains v28. The ledger now supports three contest stages:
- NOIP: existing CSP-S formal / junior-high experience eligibility.
- NOI: same-season provincial-selection formal qualification, senior-high participant, formal registration.
- NOI summer camp: same-season provincial-selection strong-performance, junior-high participant, experience registration.

Registration snapshots the stage, season, school stage, participation identity, evidence result, contest instance and timestamp. Results for NOI and the summer camp are only recordable after the corresponding instance is completed/degraded and its postmortem report exists; the result must reference that registration, instance and report timeline. Both national-event result outcomes are participation-only. Summer-camp participation does not create formal NOI qualification or any national-team eligibility.

No score thresholds, quotas, ranking competition, automatic qualification formula, national-team selection or IOI delegation rules are introduced here; those remain outside M3.14 and are handled by the subsequent national-team/IOI design milestone.


## M3.15 — National-team development and IOI delegation

The national-team workflow is a separate domain slice, not a normal contest definition. A cycle belongs to the OI season after its source NOI season: it binds the previous season's completed NOI formal instance and postmortem report, then records the following January WC, subsequent training, final national-team selection and an IOI delegation in the June–August window.

Only senior-high participants with a formal NOI registration and a recorded participation result from the bound NOI instance can be selected into the national training team. The player explicitly chooses the roster; the system does not rank candidates or impose an unconfirmed quota. NOI summer-camp experience registrations and results are excluded by construction.

WC records attendance for every training-team member. Only attendees can enter the subsequent training-completion list. The final national team must be selected from that completed-training subset. Training completion and final selection are recorded from February through July, preserving at least the August scheduling option. IOI delegation membership is frozen as its own participant-ID snapshot when scheduled and must exactly match the final national-team roster; the selected month must be June, July or August of the cycle's IOI season, and scheduling must happen before that month begins. Results are entered per frozen delegate as externally confirmed award categories and then become immutable archive facts.

The workflow intentionally does not implement score thresholds, ranking, fixed 50/4 roster limits, selection weights, training-quality conversion or IOI performance prediction. Those require separate design decisions and validated inputs.

SaveFile v29 adds `nationalTeam.cycles`, including a separately frozen `ioi.participantIds` delegation snapshot. Migration v28 → v29 initializes an empty cycle list only; it does not infer historical NOI candidates, winter-camp attendance, training, national-team selection, IOI delegation or awards.


## M3.16 — Regional site operations and organization readiness

The regional ledger now distinguishes declared site capacity from currently available capacity. Each site has an operational profile with a condition (`unassessed`, `ready`, `restricted`, `suspended`), an available-capacity value, a field-staffing readiness assessment and a timestamped note. New sites begin unassessed; v29 → v30 marks existing sites unassessed and initializes their available-capacity baseline from their previously declared capacity without inventing historical inspections. v30 → v31 marks historical personnel assignments as contest-wide (examSiteId = null) and initializes historical per-site staffing targets to zero; no historical staff-to-site mapping is inferred.

Formal cooperation is a separate optional relationship (`active` / `paused`). No relationship remains explicitly unconfirmed. A paused relationship, suspended operating condition or declared staffing shortfall blocks new contest allocation. Planned assignments freeze available capacity, operational condition, staffing readiness and partnership state in addition to the pre-existing site and province details. Operation/partnership changes are rejected while a planned contest depends on the site, preventing silent changes to the execution contract.

The regional query aggregates observed outcomes by province: hosted contests, successful/degraded outcomes, multi-site coordination and contests with personnel staffing assignments. These are counts of recorded activity, not an inferred single capability score. The management UI exposes operation assessment, available capacity, cooperation state and the operation log.

The staffing-readiness field remains a player-entered site-condition assessment and is kept separate from actual personnel allocation. M3.17 adds optional exam-site scope to personnel assignments; site-specific assignments count toward the explicitly configured service-unit target for that site, while contest-wide coordination assignments do not. Personnel monthly service capacity continues to aggregate every assignment across contests and sites. There is no automatic monthly deterioration or random site failure. M3.18 maps equipment/venue pool capacity to sites and scopes contest reservations to those allocations. Site allocations partition pool capacity; global reservations consume only the unallocated remainder. The existing M3.2.16 maintenance ledger remains the sole source of recurring charges. Its monthly assessment freezes site cost attribution as a breakdown of the same pool charge; it does not create additional transactions. The existing maintenance factor is still global, and site resource units remain abstract rather than seat/workstation counts.

SaveFile v30 adds site operation profiles, partnership records, operation history and assignment readiness snapshots. Migration v29 → v30 initializes existing sites as unassessed, creates no historical partnerships or operation events, and preserves prior assignment facts with explicitly unassessed/unconfirmed readiness snapshots. SaveFile v31 adds site scope to personnel staffing and a player-configured service-unit target to each contest-site assignment. Migration v30 → v31 maps all existing staffing to contest-wide (`examSiteId = null`) and sets historical site targets to zero; it does not infer staff-to-site history. SaveFile v32 adds site resource allocations, site-scoped reservations, site allocation change history, per-site equipment/venue targets and site-cost attribution snapshots. Migration v31 → v32 creates no historical site mappings, maps all old resource reservations to global scope, and adds zero site resource targets and empty attribution snapshots.
