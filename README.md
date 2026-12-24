# LockIn 27

A pure-monochrome, matte-obsidian Hosted PWA and native Android Home Screen Widget for 2027 Sri Lanka G.C.E. A/L Bio Science exam preparation (Biology, Chemistry, Physics).

- **Local-first & Offline-ready**: Works immediately using `localStorage` + Workbox PWA caching even before connecting Supabase.
- **Zero-bloat performance**: 0 WebGL contexts, zero `backdrop-filter` blur, zero browser permissions (`geolocation`, camera, microphone). Hardcoded `Asia/Colombo (+05:30)` time boundaries.

---

## Production Deployment Guide

### 1. Set Up Supabase Schema & Admin Access
1. Create a free Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New Query**, paste the full contents of [`supabase/schema.sql`](./supabase/schema.sql), and click **Run**.
   - This creates all strict-RLS per-user tables, the shared bilingual 35-unit NIE syllabus (`syllabus_units`), shared `mcq_questions`, `books_vault`, `books_page_index`, and the private `wiwarana-pdfs` Storage bucket for your own self-authored original Wiwarana PDFs.
3. After signing up your own account in the deployed app, copy your **User UID** from **Authentication → Users** and promote yourself to admin in SQL Editor:
   ```sql
   insert into public.app_admins (user_id)
   values ('YOUR-AUTH-USER-UUID');
   ```
   Only users in `app_admins` can write to shared library tables or upload original Wiwarana PDFs to `wiwarana-pdfs`.

### 2. Enable Open Registration in Supabase Auth
1. Go to **Authentication → Providers → Email** and verify **Email** is enabled.
2. Go to **Authentication → Settings (User Signups)** and ensure **Allow new users to sign up** is turned **ON**.
3. Under **Authentication → URL Configuration**, set your **Site URL** to your deployed Vercel URL (e.g. `https://lockin27.vercel.app`) and add it to **Redirect URLs**.

### 3. Deploy to Vercel (from Private GitHub)
1. Push this repository to a private GitHub repository and import it in [vercel.com](https://vercel.com).
2. Add the following **Environment Variables** in Vercel Project Settings (see [`.env.example`](./.env.example)):
   - `VITE_SUPABASE_URL` — your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` — your Supabase public anon key
   - `VITE_SPOTIFY_CLIENT_ID` — optional Spotify PKCE Client ID (no secret required)
   - `SUPABASE_URL` — same Supabase project URL (server-side `/api/widget-summary.ts`)
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase Service Role key (**server-side only — never prefix with `VITE_`**)
3. Deploy. Your PWA and `/api/widget-summary` serverless endpoint are now live.

### 4. Configure Spotify Developer Dashboard (Optional)
1. Open [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and create a **Web API** app.
2. Under **Redirect URIs**, register your exact deployed origin with a trailing slash:
   - `https://YOUR_VERCEL_DOMAIN.vercel.app/`
3. Copy the **Client ID** into `VITE_SPOTIFY_CLIENT_ID` on Vercel (no client secret needed — LockIn 27 uses OAuth 2.0 PKCE directly in the browser, with zero iframe or Web Playback SDK).
4. **Development Mode Note**: While your Spotify app is in Development Mode, Spotify allows up to **25 allowlisted user emails** under **User Management** in the Spotify Developer Dashboard. Add your email and your study friends' Spotify emails there. (Offline Ambient audio and Pinned Playlist deep links work even without Spotify sign-in.)

### 5. Build & Install the Android APK + Native Home Widget (No Android Studio)
1. In your GitHub repository, go to **Settings → Secrets and variables → Actions** and add:
   - `CAPACITOR_SERVER_URL` = `https://YOUR_VERCEL_DOMAIN.vercel.app`
   - Optional: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SPOTIFY_CLIENT_ID`
2. Open the **Actions** tab → select **Build Android APK** → click **Run workflow**.
3. Wait ~3–4 minutes for GitHub Actions to assemble the APK, then download the **`LockIn27-android-debug`** artifact (`app-debug.apk`).
4. Install the APK on your Android phone, open **LockIn 27 → Settings → Cloud Sync**, sign in, and generate an **Android Widget API Token**.
   - Inside the Capacitor Android app, generating a token automatically syncs it to the native home screen widget via `LockInWidgetBridge`.
5. Long-press your Android home screen → **Widgets → LockIn 27** → drop the resizable `4×2` monochrome obsidian widget onto your home screen.
   - Because the wrapper APK loads your live Vercel PWA, future web updates appear automatically without rebuilding the APK.
