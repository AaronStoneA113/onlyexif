---
name: onlyexif
theme: ToolChest Dark-First Utility (Obsidian & Amber)
stack: Static HTML + CSS + Vanilla JS
---

# DESIGN.md — OnlyEXIF

## 1. Visual Theme & Atmosphere
Focused, local-first utility workspace with dark-first surfaces (`#0b0d10`), high-contrast amber accents (`#f59e0b`), and an optional light theme (`[data-theme="light"]`).

## 2. Colours & Palette Roles

### Dark Default (`:root`)
- **Canvas (`--bg`):** `#0b0d10`
- **Surface (`--surface` / `--surface-2`):** `#13161b` / `#1b1f26`
- **Border (`--border` / `--border-hover`):** `#2a303b` / `#4b5563`
- **Text (`--text` / `--muted`):** `#eef1f6` / `#9aa3b2`
- **Accent (`--accent` / `--accent-hover`):** `#f59e0b` / `#fbbf24` (`--accent-dim`: `rgba(245, 158, 11, 0.14)`)
- **Status:** `--danger`: `#ef4444`, `--success`: `#22c55e`

### Light Theme (`[data-theme="light"]`)
- **Canvas (`--bg`):** `#f4f5f7`
- **Surface (`--surface` / `--surface-2`):** `#ffffff` / `#eef0f4`
- **Border (`--border` / `--border-hover`):** `#d5d9e2` / `#9ca3af`
- **Text (`--text` / `--muted`):** `#111827` / `#6b7280`
- **Accent (`--accent` / `--accent-hover`):** `#d97706` / `#b45309`

## 3. Typography Rules
- **UI Font (`--font`):** `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
- **Mono (`--mono`):** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`

## 4. Layout & Standardised Spacing
- **App Shell (`.app-shell`):** Full-viewport flex column (`height: 100vh; overflow: hidden`).
- **Radii:** `--radius: 10px`, `--radius-sm: 7px`.
- **Scrollbars:** Thin `6px` rounded thumbs (`var(--border)`).

## 5. Component Stylings & Elevation
- **Drag-and-Drop Overlay (`.window-drop-overlay`):** `position: absolute` scoped inside `.content-pane` (never covering the whole window chrome) with `backdrop-filter: blur(4px)`.
- **Theme-Matched Controls:** All buttons, inputs, modals, and tooltips use CSS variables; `user-select: text` only on `input`/`textarea`.

## 6. Do's and Don'ts
- **Do** keep window-wide drop handling functional while visually scoping the overlay to `.content-pane`.
- **Don't** use unstyled native `title` tooltips or hardcoded light/dark colours.
