# LockIn 27

A minimalist, monochrome study command center for **2027 Sri Lanka G.C.E. A/L Bio Science** (**Biology · Chemistry · Physics**). Built as an installable **PWA** with an optional **native Android APK** that includes a monochrome home-screen widget.

- **Web App (PWA):** [https://lockin27.vercel.app](https://lockin27.vercel.app)
- **Android APK (with Native Home-Screen Widget):** [Download latest `LockIn27.apk`](https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk)

---

## Features

- **Minimal Customizable Dashboard** — Bare rolling-odometer 2027 A/L exam countdown, 3 large subject buttons (**Biology · Chemistry · Physics**), side-by-side **Worked Hours Graph** (`7D / 14D / 30D`, zero sliders) & **All-Subjects Consistency Heatmap**, and a clean **To-Do List**. Toggle any card on/off inside Settings.
- **35 Bilingual Syllabus Units** — Official NIE Biology (10), Chemistry (14), and Physics (11) units in **English** or **Sinhala** (`topicMedium` persisted per account), with neutral monochrome mastery tags (`Weak · Revising · Rusty · Solid`).
- **Distraction-Free Study Mode** — Extra-dark focus timer (`Stopwatch`, `Pomodoro 25/5 & 50/10`, `2h MCQ`, `3h Essay`), Screen Wake Lock, 5s idle auto-fade, keyboard shortcuts (`Space / M / F / S / L / N / Esc`), slide-to-confirm finish, and auto-logged subject hours.
- **Past Paper Questions & Wiwarana Drawer** — Classified by unit, Full-Year 50-MCQ Paper Mode (options `1–5`), Smart Retry for wrong/flagged questions, bulk CSV/JSON import, 1-click error tagging, and a **Wiwarana** drawer supporting owner-authored PDFs (via signed URLs) or local BYO PDFs mapped by year & page offset.
- **Audio & Spotify Connect** — Offline Web Audio ambient presets (**Soft Rain**, **Brown Noise**, **Quiet Hum**) plus Spotify Web API PKCE remote control (Premium remote playback + Free deep-link launchers, with cross-device refresh-token sync inside your private account row).
- **Native Android Home-Screen Widget** — Minimal monochrome Capacitor Android widget displaying days left, today's worked hours, Bio/Chem/Phys breakdown, and your next to-do. Auto-provisions a per-user hashed API token on sign-in inside the APK.
- **Zero-WebGL Performance** — Pure CSS matte-obsidian surfaces, GPU-only button-origin radial lens warp transitions (`Monochrome` or `Blue Lens`), optional `Fluid` / `Galaxy` backgrounds, and optional desktop cursor spaceship.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, `vite-plugin-pwa`
- **Backend & Auth:** Supabase (PostgreSQL + RLS + Auth + private Storage)
- **Hosting & Serverless API:** Vercel (`/api/widget-summary.ts`)
- **Mobile & Widget:** Capacitor + native Kotlin `AppWidgetProvider`, compiled in the cloud via **GitHub Actions** (no local Android Studio required)

---

## Installation

### Option 1 — Web App (PWA)
Open [https://lockin27.vercel.app](https://lockin27.vercel.app) and use your browser menu → **Install app / Add to Home Screen** (or **Settings → Install LockIn 27 App**). Works on Android, iOS, and Desktop.

### Option 2 — Android APK (Includes Native Widget)
1. Download [`LockIn27.apk`](https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk).
2. Install it on your Android device (*allow installs from unknown sources once if prompted*).
3. Open **LockIn 27** and sign in — your account's widget token syncs automatically.
4. Long-press your home screen → **Widgets** → add **LockIn 27**.

Because the APK loads the live Vercel web app, future web updates appear automatically without reinstalling.

---

## Self-Hosting Setup

### 1. Supabase
1. Create a new Supabase project (recommended region: **Singapore / `ap-southeast-1`**).
2. Open **SQL Editor** and run `supabase/schema.sql`, then ensure permissions are granted:
   ```sql
   grant usage on schema public to anon, authenticated;
   grant select, insert, update, delete on all tables in schema public to authenticated;
   grant usage, select on all sequences in schema public to authenticated;
   alter table app_settings add column if not exists spotify_refresh_token text;
   ```
3. Under **Authentication → Sign In / Providers**, enable **Allow new users to sign up**.
4. Under **Authentication → URL Configuration**, set **Site URL** to your deployed domain and add `https://YOUR_DOMAIN/**` to **Redirect URLs**.
5. After creating your account, grant yourself admin access (to upload shared Wiwarana PDFs and manage shared MCQs):
   ```sql
   insert into app_admins (user_id) values ('YOUR_USER_UID');
   ```

### 2. Vercel Deployment & Environment Variables
Import the repository into Vercel and add:

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | Client & Build | Full Supabase Project URL (`https://<id>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Client & Build | Supabase Publishable / `anon` key |
| `VITE_SPOTIFY_CLIENT_ID` | Client & Build | Spotify Developer App Client ID (PKCE, optional) |
| `SUPABASE_URL` | Server only | Same Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Supabase Secret / `service_role` key (used by `/api/widget-summary.ts`) |
| `VITE_APK_DOWNLOAD_URL` | Optional | Override APK release download link |

> **Security:** Never commit `.env` files or place `SUPABASE_SERVICE_ROLE_KEY` in client code or `VITE_*` variables.

### 3. Spotify Developer App (Optional)
1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) using **Web API**.
2. Add your exact Redirect URI (including trailing `/`): `https://YOUR_DOMAIN/` (and `http://127.0.0.1:5173/` for local dev — Spotify rejects `localhost`).
3. Under **User Management**, allowlist your test emails (Spotify's February 2026 Development Mode rules require a Premium developer account and cap Development Mode apps at 5 authorized users).

### 4. Building the Android APK via GitHub Actions
1. Add a repository secret in **GitHub → Settings → Secrets and variables → Actions**:
   - `CAPACITOR_SERVER_URL`: your live Vercel URL (e.g., `https://lockin27.vercel.app`, no trailing slash).
2. Go to **Actions → Build Android APK → Run workflow**.
3. Download the **`LockIn27-android-debug`** artifact, unzip it, rename `app-debug.apk` to `LockIn27.apk`, and attach it to a new GitHub Release.
