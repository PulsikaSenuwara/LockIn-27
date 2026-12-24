package com.lockin27.app

import android.content.Context
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Lightweight Capacitor bridge plugin that stores apiBaseUrl + widgetToken in
 * Android SharedPreferences and triggers an immediate home screen widget refresh.
 */
@CapacitorPlugin(name = "LockInWidgetBridge")
class LockInWidgetBridgePlugin : Plugin() {

    @PluginMethod
    fun saveConfig(call: PluginCall) {
        val apiBaseUrl = call.getString("apiBaseUrl")?.trim()?.trimEnd('/')
        val token = call.getString("token")?.trim()

        if (apiBaseUrl.isNullOrEmpty() || token.isNullOrEmpty()) {
            call.reject("apiBaseUrl and token are required.")
            return
        }

        val prefs = context.getSharedPreferences(LockInWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(LockInWidgetProvider.KEY_API_BASE_URL, apiBaseUrl)
            .putString(LockInWidgetProvider.KEY_WIDGET_TOKEN, token)
            .apply()

        LockInWidgetProvider.triggerImmediateRefresh(context)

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
            .apply()

        LockInWidgetProvider.triggerImmediateRefresh(context)

        val result = JSObject()
        result.put("cleared", true)
        call.resolve(result)
    }

    @PluginMethod
    fun refreshWidget(call: PluginCall) {
        LockInWidgetProvider.triggerImmediateRefresh(context)

        val result = JSObject()
        result.put("refreshed", true)
        call.resolve(result)
    }
}
