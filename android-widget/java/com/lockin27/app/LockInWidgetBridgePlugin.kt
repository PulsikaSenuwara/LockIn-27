package com.lockin27.app

import android.content.Context
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

/**
 * Lightweight Capacitor bridge plugin that stores apiBaseUrl, widgetToken, and live
 * summary JSON in Android SharedPreferences and triggers immediate Home Screen Widget updates.
 */
@CapacitorPlugin(name = "LockInWidgetBridge")
class LockInWidgetBridgePlugin : Plugin() {

    @PluginMethod
    fun saveConfig(call: PluginCall) {
        val rawApiBaseUrl = call.getString("apiBaseUrl")?.trim()?.trimEnd('/')
        val token = call.getString("token")?.trim()

        if (token.isNullOrEmpty()) {
            call.reject("token is required.")
            return
        }

        val resolvedBaseUrl = LockInWidgetProvider.resolveApiBaseUrl(rawApiBaseUrl)

        val prefs = context.getSharedPreferences(LockInWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(LockInWidgetProvider.KEY_API_BASE_URL, resolvedBaseUrl)
            .putString(LockInWidgetProvider.KEY_WIDGET_TOKEN, token)
            .apply()

        LockInWidgetProvider.triggerImmediateRefresh(context)

        val result = JSObject()
        result.put("saved", true)
        call.resolve(result)
    }

    @PluginMethod
    fun saveSummary(call: PluginCall) {
        val summaryJson = call.getString("summaryJson")?.trim()
        if (summaryJson.isNullOrEmpty()) {
            call.reject("summaryJson is required.")
            return
        }

        val parsed = runCatching { JSONObject(summaryJson) }.getOrNull()
        if (parsed == null) {
            call.reject("summaryJson must be valid JSON.")
            return
        }

        val prefs = context.getSharedPreferences(LockInWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(LockInWidgetProvider.KEY_CACHED_JSON, summaryJson)
            .putLong(LockInWidgetProvider.KEY_LAST_LOCAL_PUSH_MS, System.currentTimeMillis())
            .apply()

        LockInWidgetProvider.applyLocalSummaryAndRefresh(context)

        val result = JSObject()
        result.put("saved", true)
        call.resolve(result)
    }

    @PluginMethod
    fun clearConfig(call: PluginCall) {
        val prefs = context.getSharedPreferences(LockInWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(LockInWidgetProvider.KEY_WIDGET_TOKEN)
            .remove(LockInWidgetProvider.KEY_CACHED_JSON)
            .remove(LockInWidgetProvider.KEY_LAST_LOCAL_PUSH_MS)
            .apply()

        LockInWidgetProvider.triggerImmediateRefresh(context)

        val result = JSObject()
        result.put("cleared", true)
        call.resolve(result)
    }

    @PluginMethod
    fun refreshWidget(call: PluginCall) {
        val prefs = context.getSharedPreferences(LockInWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(LockInWidgetProvider.KEY_LAST_LOCAL_PUSH_MS)
            .apply()

        LockInWidgetProvider.triggerImmediateRefresh(context)

        val result = JSObject()
        result.put("refreshed", true)
        call.resolve(result)
    }
}
