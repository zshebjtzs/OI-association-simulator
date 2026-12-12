# Tutorial and onboarding architecture

## Responsibilities

The tutorial system explains existing game functions. It does not own game rules, execute business commands, or gate access to any feature.

The opening story is a presentation layer before game creation. It can be skipped without changing the created GameState.

The first-run onboarding is a per-save player-guidance flow. Its state is persisted in `GameState.tutorial`, so progress and dismissal follow the current playthrough across reloads and platforms.

The event system remains independent. This delivery does not make events automatically trigger contextual tutorials; that trigger policy remains open in product design Issue #11.

## First-run flow

1. Opening story: shown before creating a new game; continue and skip both enter the same creation path.
2. Workspace overview: explains the global status bar, primary navigation, main workspace, and current-goal panel.
3. First operation: asks the player to enter Contest Management and create the first NOIP preparation project.
4. Free operation: after the actual contest instance and preparation project exist, onboarding completes. The player can continue in any module.

The flow is non-blocking. The player can navigate and use all available functions at any time.

## State model

`TutorialState` stores:

- `onboardingStatus`: `not-started`, `in-progress`, `completed`, or `dismissed`.
- `completedStepIds`: the set-like ordered list of completed first-run steps.

Transitions are pure functions in `src/core/domain/tutorial/commands.ts`.

A step is recorded only after its corresponding real action:
- `workspace-overview`: the player navigates to Contest Management.
- `create-first-contest`: the first NOIP preparation project and contest instance are successfully created.

Dismissing onboarding changes the state to `dismissed`. It will not automatically start again for that save. Completion and dismissal are distinct states.

## Persistence

SaveFile v22 adds `GameState.tutorial`.

The v21 → v22 migration sets existing saves to `dismissed` with no inferred completed steps. This prevents an upgrade from unexpectedly starting a first-run tutorial for an existing playthrough.

Tutorial state is per-save. Cross-save tutorial preferences are not part of this implementation.

## Explicit exclusions

- Contextual tutorials triggered by first unlock, first visit, or game events.
- A global tutorial preference shared across save slots.
- Story branches, random narrative, and event-chain authoring.
- Modal step locking or any requirement to finish tutorials before using game features.


## In-game help center

The in-game help center is a read-only reference layer. It is separate from onboarding progress and does not start, resume, reset, or dismiss the first-run tutorial.

Help topics are maintained as typed static content in `src/data/help-topics.ts`. The catalog covers only capabilities currently shipped in the web vertical slice: opening context and onboarding, overview guidance, contest preparation, personnel and resources, finance, events, monthly progression, and postmortem archives.

Topics may link to their corresponding workspace section. Following a link changes only the UI section; it does not execute a game command, advance time, or mutate `GameState`. Opening, switching, and closing the help center likewise do not persist any state.

The help catalog has automated checks for unique identifiers, non-empty content, supported navigation targets, and coverage of the shipped player-facing modules. It intentionally does not describe proposed systems as existing features.
