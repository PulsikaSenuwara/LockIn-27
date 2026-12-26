package com.lockin27.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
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

/**
 * Pure-monochrome native Android Home Screen Widget for LockIn 27.
 * - Renders live SharedPreferences payloads pushed directly from the app with zero network wait.
 * - Always computes the permanent 2027-08-03 countdown locally in Asia/Colombo (+05:30)
 *   so days remaining stays accurate even completely offline.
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

        private fun isValidSummaryObject(json: JSONObject): Boolean {
            return json.has("todayTotalFormatted") || json.has("daysLeft")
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

            // Always render live offline-accurate countdown to 2027-08-03
            val liveDaysLeft = computeDaysUntilExamColombo()
            views.setTextViewText(R.id.widget_days_left, liveDaysLeft.toString())

            if (summary == null) {
                views.setTextViewText(R.id.widget_today_total, "0h 0m today")
                views.setTextViewText(R.id.widget_bio_pill, "BIO 0h 0m")
                views.setTextViewText(R.id.widget_chem_pill, "CHEM 0h 0m")
                views.setTextViewText(R.id.widget_phys_pill, "PHYS 0h 0m")
                views.setTextViewText(
                    R.id.widget_next_todo,
                    if (hasToken) "Open LockIn 27 to sync" else "Open LockIn 27 to get started"
                )
                return views
            }

            val cachedDateKey = summary.optString("todayDateKey", "")
            val isSameColomboDay =
                cachedDateKey.isEmpty() || cachedDateKey == getTodayColomboDateKey()

            val todayTotal = if (isSameColomboDay) {
                summary.optString("todayTotalFormatted", "0h 0m")
            } else {
                "0h 0m"
            }
            val streakDays = summary.optInt("streakDays", 0)
            val coveragePercent = summary.optInt("coveragePercent", 0)
            val monthTotal = summary.optString("monthTotalFormatted", "")

            val topRightText = if (streakDays > 0) {
                "$todayTotal today · ${streakDays}d"
            } else {
                "$todayTotal today"
            }
            views.setTextViewText(R.id.widget_today_total, topRightText)

            var bioText = "BIO 0h 0m"
            var chemText = "CHEM 0h 0m"
            var physText = "PHYS 0h 0m"

            if (isSameColomboDay) {
                val subjects = summary.optJSONArray("subjects")
                if (subjects != null) {
                    for (i in 0 until subjects.length()) {
                        val obj = subjects.optJSONObject(i) ?: continue
                        val code = obj.optString("code", "")
                        val formatted = obj.optString("formatted", "0h 0m")
                        when (code) {
                            "BIO" -> bioText = "BIO $formatted"
                            "CHEM" -> chemText = "CHEM $formatted"
                            "PHYS" -> physText = "PHYS $formatted"
                        }
                    }
                }
            }

            views.setTextViewText(R.id.widget_bio_pill, bioText)
            views.setTextColor(R.id.widget_bio_pill, Color.parseColor("#FFFFFF"))

            views.setTextViewText(R.id.widget_chem_pill, chemText)
            views.setTextColor(R.id.widget_chem_pill, Color.parseColor("#A1A1AA"))

            views.setTextViewText(R.id.widget_phys_pill, physText)
            views.setTextColor(R.id.widget_phys_pill, Color.parseColor("#71717A"))

            val rawTodo = summary.optString("nextTodo", "").trim()
            val footerLine = if (rawTodo.isNotEmpty() && rawTodo != "All clear for today") {
                rawTodo
            } else if (coveragePercent > 0 || (monthTotal.isNotEmpty() && monthTotal != "0h 0m")) {
                val parts = mutableListOf<String>()
                if (monthTotal.isNotEmpty() && monthTotal != "0h 0m") {
                    parts.add("$monthTotal this month")
                }
                if (coveragePercent > 0) {
                    parts.add("$coveragePercent% covered")
                }
                parts.joinToString(" · ")
            } else {
                "All clear for today"
            }
            views.setTextViewText(R.id.widget_next_todo, footerLine)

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
