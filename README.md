# BriefReady

Turn one pasted project request into an editable brief that separates what is **Confirmed** from what still needs the client’s answer.

- **Team:** Royal (Chaitanya Kulkarni, Karansinh Patil)
- **College:** D.Y. Patil School of Engineering & Management

## Features Implemented

1. **Paste & Side-by-Side Highlighted Original**
   - Preserves exact client wording while highlighting Confirmed details, Unclear/Partial details, and flagged Vague terms (`"modern"`, `"simple"`, `"ASAP"`, `"quickly"`, `"etc."`, `"a few"`, etc.).
   - Interactive phrase inspector explains *why* any highlighted phrase cannot be built as written.
2. **Deterministic Browser-Side Rule Engine**
   - Evaluates 9 key project decisions: Deliverable, Pages & Structure, Features, Timeline, Budget, Technical & Design Constraints, Content & Assets, Domain & Hosting, and Approval / Definition of Done.
   - Detects partially stated details (e.g., `"5 pages"` without listing which pages, `"landing page"` without sections, `"a few photos"` without written copy).
   - Identical input always produces identical output.
3. **Assumption-Free Editable Draft & Deliverables Checklist**
   - Draft brief fields and deliverables checklist are generated from confirmed quotes only.
   - Unresolved fields explicitly read `To be confirmed` instead of guessing.
4. **Prioritised Client Questions & One-Click Copy**
   - Split into **Answer first** (scope, timeline, budget blockers) and **Settle next** (content, hosting, approval).
   - Ready-to-send message preview, one-click Copy buttons (`Copy Brief`, `Copy Checklist`, `Copy Questions`, `Copy All`), plus `.md`, `.txt`, and Print/PDF exports.
5. **Customizable Rules & Device-Only History**
   - Toggle or add custom vague terms and required decisions in the browser (`localStorage`).
   - Save and reload reviewed briefs locally on the device only.
6. **Responsible Design**
   - 100% client-side static HTML/CSS/JS — no backend, login, tracking, or data upload.
   - Safe DOM creation (`textContent` / `createTextNode`, strict CSP) to prevent script injection.
   - Accessible light/dark themes, keyboard navigation, visible `:focus-visible` outlines, and status badges using text + icons alongside color.

## Running Locally & Static Hosting

Open `index.html` directly in a browser, or serve statically with:

```sh
npx serve .
```

### Deploy on Render

This repository includes a [`render.yaml`](render.yaml) Static Site Blueprint.

1. Sign in at [Render](https://dashboard.render.com).
2. Click **New + → Blueprint** (or open `https://render.com/deploy?repo=https://github.com/karansinhpatil11/BriefReady`) and connect `karansinhpatil11/BriefReady`.
3. Confirm **Apply** — Render will deploy the static site from branch `main` with security headers enabled.

Or create **New + → Static Site** manually with **Build Command** left empty and **Publish Directory** set to `.`.

## Running Tests

```sh
node tests/analyzer.test.js
```
