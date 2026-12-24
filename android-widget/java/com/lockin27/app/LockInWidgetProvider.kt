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
import java.net.URLEncoder
import java.util.concurrent.Executors

/**
 * Pure-monochrome native Android Home Screen Widget for LockIn 27.
 * Fetches /api/widget-summary on a background thread, caches the last response
 * in SharedPreferences for instant offline rendering, and opens LockIn 27 on tap.
 */
class LockInWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val pendingResult = goAsync()
        executor.execute {
            try {
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val baseUrl = prefs.getString(KEY_API_BASE_URL, null)?.trim()?.trimEnd('/')
                val token = prefs.getString(KEY_WIDGET_TOKEN, null)?.trim()

                val freshJson = if (!baseUrl.isNullOrEmpty() && !token.isNullOrEmpty()) {
                    fetchSummaryJson(baseUrl, token)
                } else {
                    null
                }

                val jsonToRender = if (freshJson != null) {
                    prefs.edit().putString(KEY_CACHED_JSON, freshJson).apply()
                    freshJson
                } else {
                    prefs.getString(KEY_CACHED_JSON, null)
                }

                val parsed = jsonToRender?.let {
                    runCatching { JSONObject(it) }.getOrNull()
                }

                for (appWidgetId in appWidgetIds) {
                    val views = buildRemoteViews(context, parsed, !token.isNullOrEmpty())
                    appWidgetManager.updateAppWidget(appWidgetId, views)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    private fun fetchSummaryJson(baseUrl: String, token: String): String? {
        var connection: HttpURLConnection? = null
        return try {
            val encodedToken = URLEncoder.encode(token, "UTF-8")
            val endpoint = URL("$baseUrl/api/widget-summary?token=$encodedToken")
            connection = (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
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

        if (summary == null) {
            views.setTextViewText(R.id.widget_days_left, "—")
            views.setTextViewText(R.id.widget_today_total, "0h 0m today")
            views.setTextViewText(R.id.widget_bio_pill, "BIO 0h 0m")
            views.setTextViewText(R.id.widget_chem_pill, "CHEM 0h 0m")
            views.setTextViewText(R.id.widget_phys_pill, "PHYS 0h 0m")
            views.setTextViewText(
                R.id.widget_next_todo,
                if (hasToken) "Offline · Waiting to sync" else "Open Settings to link widget token"
            )
            return views
        }

        val daysLeft = summary.optInt("daysLeft", 0)
        val todayTotal = summary.optString("todayTotalFormatted", "0h 0m")
        val nextTodo = summary.optString("nextTodo", "All clear for today")

        views.setTextViewText(R.id.widget_days_left, daysLeft.toString())
        views.setTextViewText(R.id.widget_today_total, "$todayTotal today")
        views.setTextViewText(R.id.widget_next_todo, nextTodo)

        var bioText = "BIO 0h 0m"
        var chemText = "CHEM 0h 0m"
        var physText = "PHYS 0h 0m"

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

        views.setTextViewText(R.id.widget_bio_pill, bioText)
        views.setTextColor(R.id.widget_bio_pill, Color.parseColor("#FFFFFF"))

        views.setTextViewText(R.id.widget_chem_pill, chemText)
        views.setTextColor(R.id.widget_chem_pill, Color.parseColor("#A1A1AA"))

        views.setTextViewText(R.id.widget_phys_pill, physText)
        views.setTextColor(R.id.widget_phys_pill, Color.parseColor("#71717A"))

        return views
    }

    companion object {
        const val PREFS_NAME = "lockin27_widget_prefs"
        const val KEY_API_BASE_URL = "api_base_url"
        const val KEY_WIDGET_TOKEN = "widget_token"
        const val KEY_CACHED_JSON = "cached_summary_json"

        private val executor = Executors.newSingleThreadExecutor()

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
