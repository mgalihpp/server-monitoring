# PM2 Log Scroll-To-Bottom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a floating control when the PM2 log viewer is scrolled away from the newest entries and return smoothly to the bottom when activated.

**Architecture:** Keep log ordering and pagination unchanged. Track the scroll container position locally, derive visibility from its distance to the bottom, and render a small control inside the existing terminal-style card.

**Tech Stack:** Next.js 16, React 19, TypeScript, Bun test, lucide-react, Tailwind CSS.

## Global Constraints

- Package manager is bun only.
- After code changes run `bun run lint --write` and `bunx tsc --noEmit`.
- Preserve existing PM2 log pagination and oldest-first display order.

---

### Task 1: Add scroll position behavior

**Files:**
- Create: `features/pm2/lib/log-scroll.ts`
- Test: `features/pm2/lib/log-scroll.test.ts`
- Modify: `features/pm2/components/pm2-log-viewer.tsx`

- [ ] **Step 1: Write the failing test** for a 24px bottom threshold.
- [ ] **Step 2: Run `bun test features/pm2/lib/log-scroll.test.ts` and verify failure.**
- [ ] **Step 3: Implement the helper and wire the viewer's scroll listener.**
- [ ] **Step 4: Render a `Scroll to bottom` button only when away from the bottom; use smooth scrolling on click.**
- [ ] **Step 5: Run the focused test, lint, and typecheck.**
- [ ] **Step 6: Commit the feature and push the current branch.**
