# LockIn 27

A minimalist, monochrome study command center for **2027 Sri Lanka G.C.E. A/L Bio Science** (**Biology · Chemistry · Physics**). Built as an installable **PWA** with an optional **native Android APK** featuring a translucent home-screen widget and Android 16 Live Updates / Samsung One UI Now Bar support.

- **Web App (PWA):** [https://lockin27.vercel.app](https://lockin27.vercel.app)
- **Android APK (Native Widget + Live Study Notifications):** [Download latest `LockIn27.apk`](https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk)

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/dashboard-desktop.png" alt="LockIn 27 Desktop Dashboard" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/week-planner.png" alt="Week Planner" width="48%" />
  <img src="docs/screenshots/study-mode.png" alt="Study Mode" width="48%" />
</p>

<p align="center">
  <img src="docs/screenshots/dashboard-mobile.png" alt="Mobile Dashboard" width="48%" />
  <img src="docs/screenshots/mcq-mode.png" alt="MCQ Mode" width="48%" />
</p>

<p align="center">
  <img src="docs/screenshots/live-notification.png" alt="Android Live Study Notification" width="48%" />
  <img src="docs/screenshots/android-widget.png" alt="Android Home Screen Widget" width="48%" />
</p>

---

## Features

- **Minimal Customizable Dashboard** — Rolling-odometer 2027 A/L exam countdown with a centered daily worked-time pill, 3 large subject buttons (**Biology · Chemistry · Physics**) showing today's study time, a compact **This Week** planner card, side-by-side **Worked Hours Graph** (`7D / 14D / 30D` with hover/tap daily `BIO / CHEM / PHYS` tooltips) & **All-Subjects Consistency Heatmap**, and a clean **To-Do List**. Reorder or toggle any card inside Settings.
- **Week Planner** — Desktop & mobile hourly timetable with auto-fit visible hours, permanent dark translucent subject tints (`Biology` sage/green, `Chemistry` blue, `Physics` amber, `General` neutral), compact circular quick-start Play buttons, and a reorderable Dashboard card.
- **35 Bilingual Syllabus Units** — Official NIE Biology (10), Chemistry (14), and Physics (11) units in **English** or **Sinhala** (`topicMedium` persisted per account), with neutral monochrome mastery tags (`Weak · Revising · Rusty · Solid`).
- **Distraction-Free, Background-Proof Study Mode** — Wall-clock (`Date.now()`) timers (`Stopwatch`, `Pomodoro 25/5 & 50/10`, `2h MCQ`, `3h Essay`) that stay accurate across app switches, locked screens, and Android background throttling, with Screen Wake Lock, 5s idle auto-fade, keyboard shortcuts (`Space / M / F / S / L / N / Esc`), slide-to-confirm finish, and auto-logged subject hours.
- **Past Paper MCQs & Physics Wiwarana** — Full-Year 50-MCQ Paper Mode (options `1–5`), mobile pinch-to-zoom (`1x–4x`) and double-tap zoom for paper images, Smart Retry for wrong/flagged questions, 1-click error tagging, and **Wiwarana explanations for Physics**.
- **See Demo Mode** — Preview the full app from the login screen using isolated in-memory sample data (no account needed, zero database calls, private paper packs gated behind sign-up).
- **Audio & Spotify Connect** — Offline Web Audio ambient presets (**Soft Rain**, **Brown Noise**, **Quiet Hum**) plus Spotify Web API PKCE remote control (Premium remote playback + Free deep-link launchers, with cross-device refresh-token sync inside your private account row).
- **Native Android Extras (APK Only)**
  - **Live Study Notifications (Android 16 Live Updates / Samsung One UI Now Bar)** — Subject-color accented status bar pill with a live ticking countdown/stopwatch, Now Bar lock screen card, and native-first **Pause / Resume / Finish** controls that update instantaneously even when the app is backgrounded or locked.
  - **Home-Screen Widget** — Borderless translucent Bento Galaxy widget showing days left, today's worked hours, and Bio/Chem/Phys breakdown. Auto-provisions a per-user hashed API token on sign-in inside the APK.
- **Zero-WebGL Performance & Smart Auto-Updates** — Pure CSS matte-obsidian surfaces, upgraded **Monochrome Galaxy** background (ambient drift, scroll/touch parallax, staggered twinkling stars), subtle tap/click ripple, GPU-only radial lens warp transitions, and automatic update checks that defer reloads during active Study or MCQ sessions.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, `vite-plugin-pwa`
- **Backend & Auth:** Supabase (PostgreSQL + RLS + Auth + private Storage)
- **Hosting & Serverless API:** Vercel (`/api/widget-summary.ts`)
- **Mobile & Native Plugins:** Capacitor + native Kotlin (`AppWidgetProvider` & `StudyNotificationPlugin`), compiled in the cloud via **GitHub Actions** (no local Android Studio required)

---

## Installation

### Option 1 — Web App (PWA)
Open [https://lockin27.vercel.app](https://lockin27.vercel.app) and use your browser menu → **Install app / Add to Home Screen** (or **Settings → Install LockIn 27 App**). Works on Android, iOS, and Desktop.

### Option 2 — Android APK (Includes Native Widget & Live Study Notifications)
1. Download [`LockIn27.apk`](https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk).
2. Install it on your Android device (*allow installs from unknown sources once if prompted*).
3. Open **LockIn 27** and sign in — your account's widget token syncs automatically.
4. Long-press your home screen → **Widgets** → add **LockIn 27**.
5. Optional: enable **Live Study Notifications** in **LockIn 27 → Settings**.
   - **Samsung One UI users:** If the notification only appears in the shade instead of the status bar pill / lock screen Now Bar, turn on **Settings → Developer options → Live notifications for all apps**.

Because the APK loads the live Vercel web app, future web updates appear automatically without reinstalling. Native widget XML and Kotlin notification updates require installing a newer APK release.

---

## Self-Hosting Setup

### 1. Supabase
1. Create a new Supabase project (recommended region: **Singapore / `ap-southeast-1`**).
2. Open **SQL Editor** and run `supabase/schema.sql`, then ensure permissions are granted:
   ```sql
   grant usage on schema public to anon, authenticated;
   grant select, insert, update, delete on all tables in schema public to authenticated;
   grant usage, select on all sequences in schema public to authenticated;
   grant select, insert, update, delete on table public.widget_tokens to service_role;
   revoke all on table public.widget_tokens from anon;
   alter table app_settings add column if not exists spotify_refresh_token text;
   notify pgrst, 'reload schema';
   ```
3. Under **Authentication → Sign In / Providers**, enable **Allow new users to sign up**.
4. Under **Authentication → URL Configuration**, set **Site URL** to your deployed domain and add `https://YOUR_DOMAIN/**` to **Redirect URLs**.
5. After creating your account, grant yourself admin access (to upload shared paper packs and Physics Wiwarana):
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
3. Attach the built APK named **`LockIn27.apk`** to a new GitHub Release (or automate this step with `softprops/action-gh-release@v2`).
