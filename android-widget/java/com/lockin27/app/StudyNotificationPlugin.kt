package com.lockin27.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.lang.ref.WeakReference

/**
 * Native Android Capacitor plugin that posts a silent, live ongoing Study / Focus Mode
 * notification strictly conforming to Android 16 (API 36) Live Updates & Samsung One UI 8
 * Now Bar promotion rules, with graceful fallback on older Android versions.
 */
@CapacitorPlugin(
    name = "StudyNotification",
    permissions = [
        Permission(
            alias = "notifications",
            strings = ["android.permission.POST_NOTIFICATIONS"],
        ),
    ],
)
class StudyNotificationPlugin : Plugin() {

    override fun load() {
        super.load()
        activeInstance = WeakReference(this)
        ensureSilentChannel(context)
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        if (activeInstance?.get() === this) {
            activeInstance = null
        }
    }

    @PluginMethod
    fun start(call: PluginCall) {
        val payload = parsePayload(call, defaultPaused = false)
        // Starting a fresh session clears any previous dismissal suppression
        if (payload.sessionId != null && payload.sessionId != currentSessionId) {
            dismissedSessionId = null
        }
        currentSessionId = payload.sessionId

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasPostNotificationsPermission(context)) {
            if (!wasPermissionAlreadyPrompted(context) && getPermissionState("notifications") != PermissionState.GRANTED) {
                markPermissionPrompted(context)
                requestPermissionForAlias("notifications", call, "notificationsPermissionCallback")
                return
            }
            resolvePostResult(call, posted = false, permissionGranted = false)
            return
        }

        if (!areNotificationsEffectivelyEnabled(context)) {
            resolvePostResult(call, posted = false, permissionGranted = false)
            return
        }

        if (payload.sessionId != null && payload.sessionId == dismissedSessionId) {
            resolvePostResult(call, posted = false, permissionGranted = true)
            return
        }

        val posted = postStudyNotification(context, payload)
        resolvePostResult(call, posted = posted, permissionGranted = true)
    }

    @PermissionCallback
    private fun notificationsPermissionCallback(call: PluginCall) {
        if (!areNotificationsEffectivelyEnabled(context)) {
            resolvePostResult(call, posted = false, permissionGranted = false)
            return
        }
        val payload = parsePayload(call, defaultPaused = false)
        currentSessionId = payload.sessionId
        val posted = postStudyNotification(context, payload)
        resolvePostResult(call, posted = posted, permissionGranted = true)
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        val payload = parsePayload(call, defaultPaused = true)
        if (payload.sessionId != null && payload.sessionId == dismissedSessionId) {
            resolvePostResult(call, posted = false, permissionGranted = areNotificationsEffectivelyEnabled(context))
            return
        }
        if (!areNotificationsEffectivelyEnabled(context)) {
            resolvePostResult(call, posted = false, permissionGranted = false)
            return
        }
        currentSessionId = payload.sessionId ?: currentSessionId
        val posted = postStudyNotification(context, payload.copy(isPaused = true))
        resolvePostResult(call, posted = posted, permissionGranted = true)
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        val payload = parsePayload(call, defaultPaused = false)
        if (payload.sessionId != null && payload.sessionId == dismissedSessionId) {
            resolvePostResult(call, posted = false, permissionGranted = areNotificationsEffectivelyEnabled(context))
            return
        }
        if (!areNotificationsEffectivelyEnabled(context)) {
            resolvePostResult(call, posted = false, permissionGranted = false)
            return
        }
        currentSessionId = payload.sessionId ?: currentSessionId
        val posted = postStudyNotification(context, payload.copy(isPaused = false))
        resolvePostResult(call, posted = posted, permissionGranted = true)
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        cancelNotification(context)
        currentSessionId = null
        dismissedSessionId = null
        val result = JSObject()
        result.put("stopped", true)
        call.resolve(result)
    }

    @PluginMethod
    fun consumePendingOpenTarget(call: PluginCall) {
        val target = pendingOpenTarget
        pendingOpenTarget = null
        val result = JSObject()
        result.put("openTarget", target)
        call.resolve(result)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        ensureSilentChannel(context)
        val sdkInt = Build.VERSION.SDK_INT
        val isAndroid16Plus = sdkInt >= API_LEVEL_ANDROID_16
        val notificationsEnabled = areNotificationsEffectivelyEnabled(context)
        val canPostPromoted = if (isAndroid16Plus) canPostPromotedNotificationsSafe(context) else false
        val hasPromotableCharacteristics = if (isAndroid16Plus) {
            val cached = lastHasPromotableCharacteristics
            if (cached != null) {
                cached
            } else {
                // Dry-run build (never posted) so Settings diagnostics reflect true builder eligibility
                val now = System.currentTimeMillis()
                val probeNotification = buildStudyNotification(
                    context = context,
                    payload = StudyNotificationPayload(
                        sessionId = "probe",
                        title = "LockIn 27",
                        text = "50/10 Focus · Locked in",
                        shortLabel = "LOCK",
                        isCountdown = true,
                        isPaused = false,
                        startTimeMs = now,
                        targetEndMs = now + 50L * 60L * 1000L,
                    ),
                    nowMs = now,
                )
                checkHasPromotableCharacteristics(probeNotification)
            }
        } else {
            false
        }
        val isPromotedOngoing = if (isAndroid16Plus) checkActiveNotificationPromotedOngoing(context) else false

        val result = JSObject()
        result.put("notificationsEnabled", notificationsEnabled)
        result.put("canPostPromoted", canPostPromoted)
        result.put("canPromote", canPostPromoted)
        result.put("hasPromotableCharacteristics", hasPromotableCharacteristics)
        result.put("isPromotedOngoing", isPromotedOngoing)
        result.put("isAndroid16Plus", isAndroid16Plus)
        result.put("sdkInt", sdkInt)
        call.resolve(result)
    }

    @PluginMethod
    fun checkPromotionSupport(call: PluginCall) {
        val sdkInt = Build.VERSION.SDK_INT
        val supported = sdkInt >= API_LEVEL_ANDROID_16
        val canPostPromoted = if (supported) canPostPromotedNotificationsSafe(context) else false
        val notificationsEnabled = areNotificationsEffectivelyEnabled(context)

        val result = JSObject()
        result.put("supported", supported)
        result.put("canPostPromoted", canPostPromoted)
        result.put("notificationsEnabled", notificationsEnabled)
        result.put("sdkInt", sdkInt)
        call.resolve(result)
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        val opened = launchNotificationSettings(context)
        val result = JSObject()
        result.put("opened", opened)
        call.resolve(result)
    }

    @PluginMethod
    fun openPromotionSettings(call: PluginCall) {
        var opened = false
        var usedFallback = false

        if (Build.VERSION.SDK_INT >= API_LEVEL_ANDROID_16) {
            val primaryIntent = Intent(ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(primaryIntent)
                opened = true
            } catch (_: ActivityNotFoundException) {
                usedFallback = true
            } catch (_: Exception) {
                usedFallback = true
            }
        } else {
            usedFallback = true
        }

        if (!opened) {
            opened = launchNotificationSettings(context)
        }

        val result = JSObject()
        result.put("opened", opened)
        result.put("usedFallback", usedFallback)
        call.resolve(result)
    }

    private fun resolvePostResult(call: PluginCall, posted: Boolean, permissionGranted: Boolean) {
        val result = JSObject()
        result.put("posted", posted)
        result.put("permissionGranted", permissionGranted)
        result.put("promotedEligible", canPostPromotedNotificationsSafe(context))
        call.resolve(result)
    }

    private fun parsePayload(call: PluginCall, defaultPaused: Boolean): StudyNotificationPayload {
        val rawTitle = call.getString("title")?.trim()?.trimEnd('-', '–', '—', ' ') ?: ""
        val title = rawTitle.ifEmpty { "LockIn 27" }
        val text = call.getString("text")?.trim().takeUnless { it.isNullOrEmpty() } ?: "Focus session"
        val rawShort = call.getString("shortLabel")?.trim().takeUnless { it.isNullOrEmpty() }
            ?: deriveShortLabel(title)
        val shortLabel = sanitizeShortCriticalLabel(rawShort)
        val mode = call.getString("mode")?.trim()?.lowercase() ?: "stopwatch"
        val isCountdown = mode == "countdown"
        val isPaused = call.getBoolean("isPaused", defaultPaused) ?: defaultPaused
        val now = System.currentTimeMillis()
        val startTimeMs = readEpochMs(call, "startTimeMs", "startedAtEpochMs") ?: now
        val targetEndMs = readEpochMs(call, "targetEndMs", "endTimeEpochMs") ?: now
        val sessionId = call.getString("sessionId")?.trim().takeUnless { it.isNullOrEmpty() }

        return StudyNotificationPayload(
            sessionId = sessionId,
            title = title,
            text = text,
            shortLabel = shortLabel,
            isCountdown = isCountdown,
            isPaused = isPaused,
            startTimeMs = startTimeMs,
            targetEndMs = targetEndMs,
        )
    }

    private fun readEpochMs(call: PluginCall, primaryKey: String, fallbackKey: String): Long? {
        val raw = call.data?.opt(primaryKey)?.takeUnless { it === org.json.JSONObject.NULL }
            ?: call.data?.opt(fallbackKey)?.takeUnless { it === org.json.JSONObject.NULL }
            ?: return null
        val value = when (raw) {
            is Long -> raw
            is Int -> raw.toLong()
            is Double -> if (raw.isFinite()) raw.toLong() else null
            is Number -> raw.toLong()
            is String -> raw.trim().toDoubleOrNull()?.takeIf { it.isFinite() }?.toLong()
            else -> null
        } ?: return null
        return value.takeIf { it > 0L }
    }

    private fun emitActionToJs(action: String, sessionId: String?) {
        val data = JSObject()
        data.put("action", action)
        if (sessionId != null) {
            data.put("sessionId", sessionId)
        }
        notifyListeners(EVENT_NOTIFICATION_ACTION, data)
    }

    private fun emitOpenTargetIfListening(target: String): Boolean {
        if (!hasListeners(EVENT_NOTIFICATION_ACTION)) return false
        val data = JSObject()
        data.put("action", ACTION_OPEN_STUDY_JS)
        data.put("openTarget", target)
        notifyListeners(EVENT_NOTIFICATION_ACTION, data)
        return true
    }

    private data class StudyNotificationPayload(
        val sessionId: String?,
        val title: String,
        val text: String,
        val shortLabel: String,
        val isCountdown: Boolean,
        val isPaused: Boolean,
        val startTimeMs: Long,
        val targetEndMs: Long,
    )

    companion object {
        const val CHANNEL_ID = "lockin_study_live_v2"
        const val LEGACY_CHANNEL_ID = "lockin27_study_live_timer"
        const val CHANNEL_NAME = "Study Focus Timer"
        const val NOTIFICATION_ID = 27001

        const val ACTION_PAUSE = "com.lockin27.app.STUDY_NOTIFICATION_PAUSE"
        const val ACTION_RESUME = "com.lockin27.app.STUDY_NOTIFICATION_RESUME"
        const val ACTION_FINISH = "com.lockin27.app.STUDY_NOTIFICATION_FINISH"
        const val ACTION_DISMISSED = "com.lockin27.app.STUDY_NOTIFICATION_DISMISSED"

        const val EXTRA_SESSION_ID = "lockin_study_session_id"
        const val EXTRA_OPEN_TARGET = "openTarget"
        const val OPEN_TARGET_STUDY_MODE = "study_mode"
        const val EXTRA_PENDING_ACTION = "lockin_pending_action"

        private const val EVENT_NOTIFICATION_ACTION = "studyNotificationAction"
        private const val ACTION_OPEN_STUDY_JS = "open_study"
        private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"
        private const val EXTRA_SHORT_CRITICAL_TEXT = "android.shortCriticalText"
        private const val ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS =
            "android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS"
        private const val PREFS_NAME = "lockin27_study_notif_prefs"
        private const val KEY_PERMISSION_PROMPTED = "study_notif_permission_prompted"
        private const val API_LEVEL_ANDROID_16 = 36
        private const val MAX_SHORT_CRITICAL_CHARS = 6

        private const val REQ_OPEN_APP = 2700
        private const val REQ_PAUSE = 2701
        private const val REQ_RESUME = 2702
        private const val REQ_FINISH = 2703
        private const val REQ_DISMISS = 2704

        @Volatile
        private var activeInstance: WeakReference<StudyNotificationPlugin>? = null

        @Volatile
        private var currentSessionId: String? = null

        @Volatile
        private var dismissedSessionId: String? = null

        @Volatile
        private var lastHasPromotableCharacteristics: Boolean? = null

        @Volatile
        private var pendingOpenTarget: String? = null

        fun handleIncomingIntent(intent: Intent?) {
            val target = intent?.getStringExtra(EXTRA_OPEN_TARGET)?.trim()
            if (target != OPEN_TARGET_STUDY_MODE) return
            // Consume immediately so future resumes/recreations never re-trigger routing
            intent.removeExtra(EXTRA_OPEN_TARGET)

            val delivered = activeInstance?.get()?.emitOpenTargetIfListening(target) == true
            if (!delivered) {
                pendingOpenTarget = target
            }
        }

        fun markSessionDismissed(sessionId: String?) {
            dismissedSessionId = sessionId ?: currentSessionId
        }

        fun dispatchNativeAction(action: String, sessionId: String?) {
            activeInstance?.get()?.emitActionToJs(action, sessionId)
        }

        fun cancelNotification(context: Context) {
            runCatching {
                NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
            }
        }

        private fun deriveShortLabel(title: String): String {
            val lower = title.lowercase()
            return when {
                lower.startsWith("bio") -> "BIO"
                lower.startsWith("chem") -> "CHEM"
                lower.startsWith("phys") -> "PHYS"
                else -> sanitizeShortCriticalLabel(title)
            }
        }

        private fun sanitizeShortCriticalLabel(raw: String): String {
            val cleaned = raw.trim().replace(Regex("\\s+"), " ")
            if (cleaned.isEmpty()) return "LOCK"
            return if (cleaned.length <= MAX_SHORT_CRITICAL_CHARS) {
                cleaned
            } else {
                cleaned.substring(0, MAX_SHORT_CRITICAL_CHARS).trim()
            }
        }

        private fun wasPermissionAlreadyPrompted(context: Context): Boolean {
            return runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .getBoolean(KEY_PERMISSION_PROMPTED, false)
            }.getOrDefault(false)
        }

        private fun markPermissionPrompted(context: Context) {
            runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(KEY_PERMISSION_PROMPTED, true)
                    .apply()
            }
        }

        private fun hasPostNotificationsPermission(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
            return ContextCompat.checkSelfPermission(
                context,
                "android.permission.POST_NOTIFICATIONS",
            ) == PackageManager.PERMISSION_GRANTED
        }

        private fun areNotificationsEffectivelyEnabled(context: Context): Boolean {
            if (!hasPostNotificationsPermission(context)) return false
            return runCatching {
                NotificationManagerCompat.from(context).areNotificationsEnabled()
            }.getOrDefault(false)
        }

        private fun launchNotificationSettings(context: Context): Boolean {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return try {
                context.startActivity(intent)
                true
            } catch (_: ActivityNotFoundException) {
                false
            } catch (_: Exception) {
                false
            }
        }

        private fun canPostPromotedNotificationsSafe(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < API_LEVEL_ANDROID_16) return false
            return runCatching {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    ?: return false
                val method = nm.javaClass.getMethod("canPostPromotedNotifications")
                (method.invoke(nm) as? Boolean) ?: false
            }.getOrDefault(false)
        }

        private fun checkHasPromotableCharacteristics(notification: Notification): Boolean {
            if (Build.VERSION.SDK_INT < API_LEVEL_ANDROID_16) return false
            return runCatching {
                val method = notification.javaClass.getMethod("hasPromotableCharacteristics")
                (method.invoke(notification) as? Boolean) ?: false
            }.getOrDefault(false)
        }

        private fun checkActiveNotificationPromotedOngoing(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < API_LEVEL_ANDROID_16) return false
            return runCatching {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    ?: return false
                val promotedFlag = Notification::class.java
                    .getField("FLAG_PROMOTED_ONGOING")
                    .getInt(null)
                val active = nm.activeNotifications ?: return false
                active.any { sbn ->
                    sbn.id == NOTIFICATION_ID && (sbn.notification.flags and promotedFlag) != 0
                }
            }.getOrDefault(false)
        }

        private fun ensureSilentChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

            // Remove legacy channel ID so any previously cached low/min importance channel is bypassed
            runCatching {
                if (nm.getNotificationChannel(LEGACY_CHANNEL_ID) != null) {
                    nm.deleteNotificationChannel(LEGACY_CHANNEL_ID)
                }
            }

            val existing = nm.getNotificationChannel(CHANNEL_ID)
            if (existing != null) return

            // IMPORTANCE_DEFAULT is strictly required for Android 16 Live Update / One UI 8 Now Bar promotion;
            // null sound + disabled vibration/lights/badge keeps it completely silent.
            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Silent live timer for active LockIn 27 focus sessions"
                setSound(null, null)
                enableVibration(false)
                enableLights(false)
                setShowBadge(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            nm.createNotificationChannel(channel)
        }

        private fun buildStudyNotification(
            context: Context,
            payload: StudyNotificationPayload,
            nowMs: Long,
        ): Notification {
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(EXTRA_OPEN_TARGET, OPEN_TARGET_STUDY_MODE)
            }
            val openPendingIntent = PendingIntent.getActivity(
                context,
                REQ_OPEN_APP,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

            val dismissPendingIntent = buildReceiverPendingIntent(
                context = context,
                action = ACTION_DISMISSED,
                requestCode = REQ_DISMISS,
                sessionId = payload.sessionId,
            )

            val primaryAction = if (payload.isPaused) {
                NotificationCompat.Action.Builder(
                    0,
                    "Resume",
                    buildReceiverPendingIntent(
                        context = context,
                        action = ACTION_RESUME,
                        requestCode = REQ_RESUME,
                        sessionId = payload.sessionId,
                    ),
                ).build()
            } else {
                NotificationCompat.Action.Builder(
                    0,
                    "Pause",
                    buildReceiverPendingIntent(
                        context = context,
                        action = ACTION_PAUSE,
                        requestCode = REQ_PAUSE,
                        sessionId = payload.sessionId,
                    ),
                ).build()
            }

            val finishAction = NotificationCompat.Action.Builder(
                0,
                "Finish",
                buildReceiverPendingIntent(
                    context = context,
                    action = ACTION_FINISH,
                    requestCode = REQ_FINISH,
                    sessionId = payload.sessionId,
                ),
            ).build()

            val shortLabel = sanitizeShortCriticalLabel(payload.shortLabel)

            // Determine chronometer state strictly so countdown NEVER ticks into negative values (e.g. -00:07)
            var effectiveText = payload.text
            var useChronometer = false
            var chronometerCountDown = false
            var whenMs = nowMs

            if (payload.isPaused) {
                useChronometer = false
            } else if (payload.isCountdown) {
                val remainingMs = payload.targetEndMs - nowMs
                if (remainingMs > 1000L) {
                    useChronometer = true
                    chronometerCountDown = true
                    whenMs = payload.targetEndMs
                } else {
                    useChronometer = false
                    effectiveText = "Time's up"
                }
            } else {
                // Stopwatch / count-up mode: clamp startTimeMs <= nowMs so elapsed time is never negative
                val safeStartMs = minOf(payload.startTimeMs, nowMs)
                useChronometer = true
                chronometerCountDown = false
                whenMs = safeStartMs
            }

            val builderExtras = Bundle().apply {
                if (Build.VERSION.SDK_INT >= API_LEVEL_ANDROID_16) {
                    putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true)
                    putString(EXTRA_SHORT_CRITICAL_TEXT, shortLabel)
                }
            }

            // Standard NotificationCompat.Builder ONLY (no custom RemoteViews; colorized=false; groupSummary=false)
            val builder = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_lockin27)
                .setContentTitle(payload.title)
                .setContentText(effectiveText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setColorized(false)
                .setGroupSummary(false)
                .setAutoCancel(false)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setContentIntent(openPendingIntent)
                .setDeleteIntent(dismissPendingIntent)
                .addAction(primaryAction)
                .addAction(finishAction)
                .addExtras(builderExtras)

            if (useChronometer) {
                builder
                    .setShowWhen(true)
                    .setUsesChronometer(true)
                    .setChronometerCountDown(chronometerCountDown)
                    .setWhen(whenMs)
            } else {
                builder
                    .setUsesChronometer(false)
                    .setShowWhen(false)
            }

            val notification = builder.build()

            if (Build.VERSION.SDK_INT >= API_LEVEL_ANDROID_16) {
                notification.extras.putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true)
                notification.extras.putString(EXTRA_SHORT_CRITICAL_TEXT, shortLabel)
            }

            return notification
        }

        private fun postStudyNotification(
            context: Context,
            payload: StudyNotificationPayload,
        ): Boolean {
            if (!areNotificationsEffectivelyEnabled(context)) return false
            ensureSilentChannel(context)

            val now = System.currentTimeMillis()
            val notification = buildStudyNotification(context, payload, now)
            if (Build.VERSION.SDK_INT >= API_LEVEL_ANDROID_16) {
                lastHasPromotableCharacteristics = checkHasPromotableCharacteristics(notification)
            }

            return runCatching {
                NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
                true
            }.getOrDefault(false)
        }

        private fun buildReceiverPendingIntent(
            context: Context,
            action: String,
            requestCode: Int,
            sessionId: String?,
        ): PendingIntent {
            val intent = Intent(context, StudyNotificationActionReceiver::class.java).apply {
                this.action = action
                if (sessionId != null) {
                    putExtra(EXTRA_SESSION_ID, sessionId)
                }
            }
            return PendingIntent.getBroadcast(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
    }
}
