package com.lockin27.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * Pure-monochrome Bento Grid native Android Home Screen Widget for LockIn 27.
 * - Renders live SharedPreferences payloads pushed directly from the app with zero network wait.
 * - Always computes the permanent 2027-08-03 countdown locally in Asia/Colombo (+05:30)
 *   so days remaining stays accurate even completely offline (zero visible timezone labels).
 * - Performs background refreshes against https://lockin27.vercel.app/api/widget-summary using
 *   Authorization: Bearer and falls back cleanly to the last cached payload on any network error.
 */
class LockInWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val token = prefs.getString(KEY_WIDGET_TOKEN, null)?.trim()
        val cachedJson = prefs.getString(KEY_CACHED_JSON, null)
        val cachedParsed = cachedJson?.let { runCatching { JSONObject(it) }.getOrNull() }
        val lastLocalPushMs = prefs.getLong(KEY_LAST_LOCAL_PUSH_MS, 0L)
        val hasToken = !token.isNullOrEmpty()

        // 1. Render immediately from cached SharedPreferences (plus live offline countdown)
        renderWidgets(context, appWidgetManager, appWidgetIds, cachedParsed, hasToken)

        // 2. Skip redundant network fetch when the app just pushed fresh live state locally
        val recentlyPushedLocally =
            cachedParsed != null && (System.currentTimeMillis() - lastLocalPushMs) in 0L until LOCAL_PUSH_DEBOUNCE_MS
        val authToken = if (!token.isNullOrEmpty()) token else null
        if (authToken == null || recentlyPushedLocally) {
            return
        }

        val resolvedBaseUrl = resolveApiBaseUrl(prefs.getString(KEY_API_BASE_URL, null))
        val pendingResult = goAsync()
        executor.execute {
            try {
                val freshJson = fetchSummaryJson(resolvedBaseUrl, authToken)
                val freshParsed = freshJson?.let { runCatching { JSONObject(it) }.getOrNull() }
                if (freshJson != null && freshParsed != null && isValidSummaryObject(freshParsed)) {
                    prefs.edit().putString(KEY_CACHED_JSON, freshJson).apply()
                    renderWidgets(context, appWidgetManager, appWidgetIds, freshParsed, true)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    private fun fetchSummaryJson(baseUrl: String, token: String): String? {
        var connection: HttpURLConnection? = null
        return try {
            val endpoint = URL("$baseUrl/api/widget-summary")
            connection = (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                instanceFollowRedirects = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
            }

            if (connection.responseCode == HttpURLConnection.HTTP_OK) {
                BufferedReader(InputStreamReader(connection.inputStream)).use { reader ->
                    reader.readText()
                }
            } else {
                null
            }
        } catch (_: Exception) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    companion object {
        const val PREFS_NAME = "lockin27_widget_prefs"
        const val KEY_API_BASE_URL = "api_base_url"
        const val KEY_WIDGET_TOKEN = "widget_token"
        const val KEY_CACHED_JSON = "cached_summary_json"
        const val KEY_LAST_LOCAL_PUSH_MS = "last_local_push_ms"
        const val DEFAULT_API_BASE_URL = "https://lockin27.vercel.app"

        private const val COLOMBO_OFFSET_MS = (5 * 60 + 30) * 60 * 1000L
        private const val MS_PER_DAY = 24L * 60L * 60L * 1000L
        private const val LOCAL_PUSH_DEBOUNCE_MS = 4000L

        private val COLOR_LEADER_WHITE = Color.parseColor("#FFFFFF")
        private val COLOR_SECONDARY_SILVER = Color.parseColor("#D4D4D8")
        private val COLOR_ZERO_MUTED = Color.parseColor("#A1A1AA")

        private val executor = Executors.newSingleThreadExecutor()

        /**
         * Ensures background fetches always target a real HTTPS production origin
         * (defaulting to https://lockin27.vercel.app if unset or localhost).
         */
        fun resolveApiBaseUrl(raw: String?): String {
            val candidate = raw?.trim()?.trimEnd('/') ?: ""
            if (candidate.isEmpty()) return DEFAULT_API_BASE_URL
            val lower = candidate.lowercase(Locale.US)
            if (
                !lower.startsWith("https://") ||
                lower.contains("localhost") ||
                lower.contains("127.0.0.1") ||
                lower.contains("your_vercel_domain")
            ) {
                return DEFAULT_API_BASE_URL
            }
            return candidate
        }

        /**
         * Permanently targets August 3, 2027 (2027-08-03) silently in Asia/Colombo (+05:30).
         * Works on all Android API levels with zero external dependencies and zero network access.
         */
        fun computeDaysUntilExamColombo(nowMs: Long = System.currentTimeMillis()): Int {
            val colomboNowDay = (nowMs + COLOMBO_OFFSET_MS) / MS_PER_DAY
            val examCal = GregorianCalendar(TimeZone.getTimeZone("UTC")).apply {
                clear()
                set(2027, Calendar.AUGUST, 3, 0, 0, 0)
            }
            val examDay = examCal.timeInMillis / MS_PER_DAY
            return maxOf(0, (examDay - colomboNowDay).toInt())
        }

        fun getTodayColomboDateKey(nowMs: Long = System.currentTimeMillis()): String {
            val cal = GregorianCalendar(TimeZone.getTimeZone("GMT+05:30")).apply {
                timeInMillis = nowMs
            }
            return String.format(
                Locale.US,
                "%04d-%02d-%02d",
                cal.get(Calendar.YEAR),
                cal.get(Calendar.MONTH) + 1,
                cal.get(Calendar.DAY_OF_MONTH)
            )
        }

        private fun formatHoursMinutes(totalMinutes: Int): String {
            val safe = maxOf(0, totalMinutes)
            val hours = safe / 60
            val mins = safe % 60
            return "${hours}h ${mins}m"
        }

        private fun isValidSummaryObject(json: JSONObject): Boolean {
            return json.has("todayTotalFormatted") || json.has("daysLeft")
        }

        private fun bindSubjectTile(
            views: RemoteViews,
            durationViewId: Int,
            leadBarId: Int,
            secondaryBarId: Int,
            minutes: Int,
            formatted: String,
            totalTodayMinutes: Int,
            maxSubjectMinutes: Int
        ) {
            val safeMins = maxOf(0, minutes)
            val isLeader = maxSubjectMinutes > 0 && safeMins == maxSubjectMinutes
            val progressPct = if (totalTodayMinutes > 0 && safeMins > 0) {
                ((safeMins * 100.0) / totalTodayMinutes).roundToInt().coerceIn(4, 100)
            } else {
                0
            }

            val textColor = when {
                isLeader -> COLOR_LEADER_WHITE
                safeMins > 0 -> COLOR_SECONDARY_SILVER
                else -> COLOR_ZERO_MUTED
            }

            views.setTextViewText(durationViewId, formatted)
            views.setTextColor(durationViewId, textColor)

            if (isLeader) {
                views.setViewVisibility(leadBarId, View.VISIBLE)
                views.setViewVisibility(secondaryBarId, View.GONE)
                views.setProgressBar(leadBarId, 100, progressPct, false)
            } else {
                views.setViewVisibility(leadBarId, View.GONE)
                views.setViewVisibility(secondaryBarId, View.VISIBLE)
                views.setProgressBar(secondaryBarId, 100, progressPct, false)
            }
        }

        private fun renderWidgets(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetIds: IntArray,
            summary: JSONObject?,
            hasToken: Boolean
        ) {
            for (appWidgetId in appWidgetIds) {
                val views = buildRemoteViews(context, summary, hasToken)
                appWidgetManager.updateAppWidget(appWidgetId, views)
            }
        }

        private fun buildRemoteViews(
            context: Context,
            summary: JSONObject?,
            hasToken: Boolean
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lockin)

            val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
                ?: Intent(context, MainActivity::class.java)
            launchIntent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            val pendingIntent = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

            // Always render live offline-accurate countdown to 2027-08-03 silently in Asia/Colombo
            val liveDaysLeft = computeDaysUntilExamColombo()
            views.setTextViewText(R.id.widget_days_left, liveDaysLeft.toString())

            if (summary == null) {
                views.setTextViewText(R.id.widget_today_total, "0h 0m")
                views.setTextViewText(
                    R.id.widget_month_streak,
                    if (hasToken) "Tap to sync" else "Tap to open"
                )
                bindSubjectTile(
                    views,
                    R.id.widget_bio_duration,
                    R.id.widget_bio_progress_lead,
                    R.id.widget_bio_progress_secondary,
                    0,
                    "0h 0m",
                    0,
                    0
                )
                bindSubjectTile(
                    views,
                    R.id.widget_chem_duration,
                    R.id.widget_chem_progress_lead,
                    R.id.widget_chem_progress_secondary,
                    0,
                    "0h 0m",
                    0,
                    0
                )
                bindSubjectTile(
                    views,
                    R.id.widget_phys_duration,
                    R.id.widget_phys_progress_lead,
                    R.id.widget_phys_progress_secondary,
                    0,
                    "0h 0m",
                    0,
                    0
                )
                return views
            }

            val todayColombo = getTodayColomboDateKey()
            val cachedDateKey = summary.optString("todayDateKey", "")
            val isSameColomboDay = cachedDateKey.isEmpty() || cachedDateKey == todayColombo
            val isSameColomboMonth =
                cachedDateKey.length < 7 || cachedDateKey.substring(0, 7) == todayColombo.substring(0, 7)

            var bioMins = 0
            var chemMins = 0
            var physMins = 0
            var bioFormatted = "0h 0m"
            var chemFormatted = "0h 0m"
            var physFormatted = "0h 0m"

            if (isSameColomboDay) {
                val subjects = summary.optJSONArray("subjects")
                if (subjects != null) {
                    for (i in 0 until subjects.length()) {
                        val obj = subjects.optJSONObject(i) ?: continue
                        val code = obj.optString("code", "")
                        val mins = maxOf(0, obj.optInt("minutes", 0))
                        val formatted = obj.optString("formatted", "").ifEmpty { formatHoursMinutes(mins) }
                        when (code) {
                            "BIO" -> {
                                bioMins = mins
                                bioFormatted = formatted
                            }
                            "CHEM" -> {
                                chemMins = mins
                                chemFormatted = formatted
                            }
                            "PHYS" -> {
                                physMins = mins
                                physFormatted = formatted
                            }
                        }
                    }
                }
            }

            val computedTodayMins = bioMins + chemMins + physMins
            val reportedTodayMins = if (isSameColomboDay) maxOf(0, summary.optInt("todayTotalMinutes", computedTodayMins)) else 0
            val totalTodayMins = maxOf(computedTodayMins, reportedTodayMins)

            val todayFormatted = if (isSameColomboDay) {
                summary.optString("todayTotalFormatted", "").ifEmpty { formatHoursMinutes(totalTodayMins) }
            } else {
                "0h 0m"
            }
            views.setTextViewText(R.id.widget_today_total, todayFormatted)

            val monthFormatted = if (isSameColomboMonth) {
                summary.optString("monthTotalFormatted", "").ifEmpty { "0h 0m" }
            } else {
                "0h 0m"
            }
            val streakDays = maxOf(0, summary.optInt("streakDays", 0))
            views.setTextViewText(
                R.id.widget_month_streak,
                "$monthFormatted month · ${streakDays}d streak"
            )

            val maxSubjectMins = maxOf(bioMins, maxOf(chemMins, physMins))
            bindSubjectTile(
                views,
                R.id.widget_bio_duration,
                R.id.widget_bio_progress_lead,
                R.id.widget_bio_progress_secondary,
                bioMins,
                bioFormatted,
                totalTodayMins,
                maxSubjectMins
            )
            bindSubjectTile(
                views,
                R.id.widget_chem_duration,
                R.id.widget_chem_progress_lead,
                R.id.widget_chem_progress_secondary,
                chemMins,
                chemFormatted,
                totalTodayMins,
                maxSubjectMins
            )
            bindSubjectTile(
                views,
                R.id.widget_phys_duration,
                R.id.widget_phys_progress_lead,
                R.id.widget_phys_progress_secondary,
                physMins,
                physFormatted,
                totalTodayMins,
                maxSubjectMins
            )

            return views
        }

        /**
         * Immediately updates all active widget instances from SharedPreferences and dispatches
         * ACTION_APPWIDGET_UPDATE so Android's widget host refreshes immediately.
         */
        fun applyLocalSummaryAndRefresh(context: Context) {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, LockInWidgetProvider::class.java)
            val ids = appWidgetManager.getAppWidgetIds(component)
            if (ids.isEmpty()) return

            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val token = prefs.getString(KEY_WIDGET_TOKEN, null)?.trim()
            val cachedJson = prefs.getString(KEY_CACHED_JSON, null)
            val cachedParsed = cachedJson?.let { runCatching { JSONObject(it) }.getOrNull() }

            renderWidgets(context, appWidgetManager, ids, cachedParsed, !token.isNullOrEmpty())
            triggerImmediateRefresh(context)
        }

        fun triggerImmediateRefresh(context: Context) {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, LockInWidgetProvider::class.java)
            val ids = appWidgetManager.getAppWidgetIds(component)
            if (ids.isEmpty()) return

            val updateIntent = Intent(context, LockInWidgetProvider::class.java).apply {
                action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
            }
            context.sendBroadcast(updateIntent)
        }
    }
}
