# Tutorial de Boas-Vindas & Aba Guia (`~/guia`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a skippable 4-step first-run welcome modal (`OnboardingModal`) and a dedicated interactive `Guia` tab (`~/guia`, shortcut `4`) so new and returning Crivo users understand every workflow in under a minute.

**Architecture:** Pure frontend React/TypeScript change with zero Rust/SQLite changes and zero new dependencies. `src/lib/onboarding.ts` handles safe `localStorage` persistence (`crivo:onboarding-seen:v1`), `OnboardingModal.tsx` delivers the 4-step tour, `GuiaView.tsx` provides a scannable reference with live action buttons ("Testar agora"), and `Sidebar.tsx` + `App.tsx` wire the 4th tab, shortcut `4`, `BootSplash` handoff, and overlay keyboard isolation.

**Tech Stack:** React 19, TypeScript, Tailwind CSS, `lucide-react`, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-08-tutorial-e-guia-design.md`

## Global Constraints
- Workspace strictly `d:\Antigravity\crivo` on branch `feat/crivo-v1` (never touch `d:\Antigravity\hero-after`).
- Zero new npm or Cargo dependencies.
- Preserve Obsidian & Champagne Gold `unslop` aesthetic (no neon glows, crisp borders, `font-mono-tui`, `keycap` badges).
- Preserve all existing shortcuts (`1`, `2`, `3`, `/`, `j`, `k`, `Space`, `s`, `x`, `Esc`) and all 44 existing Vitest tests.
- Never auto-open `OnboardingModal` in `MODE === "test"` unless explicitly forced via prop, matching `BootSplash.tsx`.

## Review Focus
1. **Reopening the tour resets to step 1:** If a user reaches step 3 or 4, closes the modal, and later clicks *"Rever tour inicial"* in `Guia`, the modal must reopen at step 1 (not stuck on step 4).
2. **Keyboard isolation while `OnboardingModal` is open:** Pressing `1`/`2`/`3`/`4`/`/`/`j`/`k`/`s`/`x` behind the modal must NOT switch tabs or trigger list shortcuts; `ArrowRight`/`ArrowLeft` advance/retreat steps and `Esc` dismisses + marks seen.
3. **Resilient `localStorage` access:** Throwing/unavailable `localStorage` (private/restricted WebView) must never crash `hasSeenOnboarding()`, `markOnboardingSeen()`, or `App` startup.
4. **Backdrop drag safety:** Starting a click/selection inside `OnboardingModal` and releasing on the backdrop must not close it (`if (e.target === e.currentTarget)`).
5. **Action buttons in `GuiaView` work seamlessly:** *"Ir para o Radar"* focuses the search bar; *"Testar busca exemplo"* switches to Radar and triggers a real `handleSearch` call; *"Configurar IA"* opens `SettingsModal`.

---

### Task 1: Onboarding Storage Helper & `OnboardingModal` (`src/lib/onboarding.ts`, `src/components/OnboardingModal.tsx`)

**Files:**
- Create: `src/lib/onboarding.ts`
- Create: `src/components/OnboardingModal.tsx`
- Create: `src/__tests__/TutorialAndGuia.test.tsx`

**Interfaces:**
- Consumes: `lucide-react` icons, CSS tokens in `src/index.css`.
- Produces:
  - `src/lib/onboarding.ts`:
    - `export const ONBOARDING_STORAGE_KEY = "crivo:onboarding-seen:v1";`
    - `export function hasSeenOnboarding(): boolean`
    - `export function markOnboardingSeen(): void`
    - `export function shouldAutoOpenOnboarding(forceShow?: boolean): boolean`
  - `src/components/OnboardingModal.tsx`:
    - `export interface OnboardingModalProps { open: boolean; onClose: () => void; onOpenGuia: () => void; }`
    - `export function OnboardingModal(props: OnboardingModalProps)`

- [ ] **Step 1: Write failing Vitest tests in `src/__tests__/TutorialAndGuia.test.tsx`**

Test cases:
1. `onboarding storage helper`: `hasSeenOnboarding()` starts `false`, `markOnboardingSeen()` persists `"1"` under `ONBOARDING_STORAGE_KEY`, `shouldAutoOpenOnboarding()` returns `false` in test mode unless `forceShow: true`, and safely handles throwing `localStorage`.
2. `OnboardingModal navigation, keyboard, reopen reset, and actions`:
   - Renders step `1/4` (`Descubra sem ruído`); `Anterior` disabled on step 1.
   - Advances through steps via `Próximo` and `ArrowRight` / retreats via `ArrowLeft`.
   - Step 4 displays *"Começar no Radar"* (calls `onClose`) and *"Abrir Guia completo"* (calls `onOpenGuia`).
   - Clicking `Pular` or pressing `Escape` calls `onClose`.
   - Reopening (`open: false` -> `open: true`) resets back to step `1/4`.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/TutorialAndGuia.test.tsx`
Expected: FAIL (`../lib/onboarding` / `../components/OnboardingModal` not found).

- [ ] **Step 3: Implement `src/lib/onboarding.ts` and `src/components/OnboardingModal.tsx`**

- Implement safe `localStorage` wrappers in `src/lib/onboarding.ts`.
- Implement the 4-step Obsidian & Champagne Gold modal in `src/components/OnboardingModal.tsx` with `role="dialog"`, `aria-modal="true"`, progress bar + clickable step dots, `ArrowLeft`/`ArrowRight`/`Escape` support, backdrop `e.target === e.currentTarget` check, and step reset on `open`.

- [ ] **Step 4: Run Vitest to verify Task 1 GREEN**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/TutorialAndGuia.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/lib/onboarding.ts src/components/OnboardingModal.tsx src/__tests__/TutorialAndGuia.test.tsx
git commit -m "feat(tutorial): add onboarding storage helper and 4-step OnboardingModal"
```

---

### Task 2: Interactive `GuiaView` Tab & 4th `Sidebar` Nav Item (`src/components/GuiaView.tsx`, `src/components/Sidebar.tsx`)

**Files:**
- Create: `src/components/GuiaView.tsx`
- Modify: `src/components/Sidebar.tsx:1-75,180-235`
- Modify: `src/__tests__/TutorialAndGuia.test.tsx`

**Interfaces:**
- Consumes: `ActiveView` from `Sidebar.tsx`.
- Produces:
  - `Sidebar.tsx`: `export type ActiveView = "radar" | "estante" | "vigias" | "guia";` (4th button `Guia` with keycap `4` and `navRailY = 120` when active).
  - `GuiaView.tsx`:
    - `export interface GuiaViewProps { aiConfigured?: boolean; onStartTour: () => void; onGoToRadar: (focusSearch?: boolean) => void; onTrySampleSearch: (query: string) => void; onGoToEstante: () => void; onGoToVigias: () => void; onOpenSettings: () => void; }`
    - `export function GuiaView(props: GuiaViewProps)`

- [ ] **Step 1: Add failing Vitest tests to `src/__tests__/TutorialAndGuia.test.tsx`**

Test cases:
1. `Sidebar` renders 4th `Guia` button with keycap `4`, calls `onSelectView("guia")`, and moves the selection rail to `translateY(120px)` when `activeView === "guia"`.
2. `GuiaView` renders the 4-step overview, the 5 practical feature cards, and keyboard shortcuts cheat sheet; clicking *"Rever tour inicial"*, *"Ir para o Radar"*, *"Testar busca exemplo"*, *"Configurar IA"*, *"Ir para Estante"*, and *"Ir para Vigias"* invokes their respective callbacks.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/TutorialAndGuia.test.tsx`
Expected: FAIL (`GuiaView` does not exist; `Sidebar` has no `Guia` button).

- [ ] **Step 3: Implement `src/components/GuiaView.tsx` and update `src/components/Sidebar.tsx`**

- Add `"guia"` to `ActiveView`, update `navRailY`, and add the `Guia` (`BookOpen`, `<kbd className="keycap">4</kbd>`) button to `Sidebar.tsx`.
- Build `GuiaView.tsx` in the Obsidian & Champagne Gold visual system: header (`~/guia`) with *"Rever tour inicial"*, 4-step workflow strip, 5 concise practical cards with action buttons, and keycap shortcut reference grid.

- [ ] **Step 4: Run Vitest to verify Task 2 GREEN**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/TutorialAndGuia.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/components/GuiaView.tsx src/components/Sidebar.tsx src/__tests__/TutorialAndGuia.test.tsx
git commit -m "feat(tutorial): add interactive GuiaView tab and Sidebar Guia nav item"
```

---

### Task 3: `App.tsx` Wiring, Shortcut `4`, `BootSplash` Handoff & Full Verification

**Files:**
- Modify: `src/App.tsx:1-295,620-870`
- Modify: `src/__tests__/TutorialAndGuia.test.tsx`

**Interfaces:**
- Consumes: `src/lib/onboarding.ts`, `OnboardingModal`, `GuiaView`, `BootSplash` (`onDone`).
- Produces: End-to-end first-run welcome tour + `~/guia` tab (`4`) integrated into `App`.

- [ ] **Step 1: Add failing `App` integration tests to `src/__tests__/TutorialAndGuia.test.tsx`**

Test cases:
1. Pressing `4` switches to `~/guia`; pressing `4` while typing in an input is ignored.
2. Clicking *"Rever tour inicial"* inside `~/guia` opens `OnboardingModal`, blocks `1`/`2`/`3`/`4`/`/` background shortcuts while open, marks onboarding seen on close (`Esc` or *"Começar no Radar"*), and *"Abrir Guia completo"* closes modal and navigates to `~/guia`.
3. Clicking *"Testar busca exemplo"* inside `~/guia` navigates to Radar and invokes `search_materials`.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/TutorialAndGuia.test.tsx`
Expected: FAIL (`4` shortcut and `GuiaView` not wired in `App.tsx`).

- [ ] **Step 3: Wire `OnboardingModal`, `GuiaView`, shortcut `4`, and `BootSplash` handoff in `src/App.tsx`**

- Add `onboardingOpen` state; open automatically on `BootSplash` `onDone` when `shouldAutoOpenOnboarding()` is `true` (never overlapping the ~1.6s splash, never auto-opening during unit tests).
- Add `handleCloseOnboarding` (calls `markOnboardingSeen()` + `setOnboardingOpen(false)`) and `handleOnboardingOpenGuia` (marks seen, closes modal, `switchView("guia")`).
- Add `4` -> `switchView("guia")` in global `keydown` handler; guard `1`/`2`/`3`/`4`/`/` and `anyOverlayOpen` with `onboardingOpen`; close `onboardingOpen` on `Escape` and mark seen.
- Render `GuiaView` when `renderedView === "guia"` and mount `<OnboardingModal ... />`.

- [ ] **Step 4: Run full Vitest suite and production build**

Run:
- `Set-Location d:\Antigravity\crivo; npm.cmd run test` → Expected: ALL test files PASS (44 existing + new tutorial/guia tests).
- `Set-Location d:\Antigravity\crivo; npm.cmd run build` → Expected: `tsc && vite build` exit 0.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/App.tsx src/__tests__/TutorialAndGuia.test.tsx
git commit -m "feat(tutorial): wire OnboardingModal, Guia tab, shortcut 4, and BootSplash handoff in App"
```
