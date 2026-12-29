package com.lockin27.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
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
import java.util.Locale

/**
 * Native Android Capacitor plugin that posts a silent, live ongoing Study / Focus Mode
 * notification strictly conforming to Android 16 (API 36) Live Updates & Samsung One UI 8
 * Now Bar promotion rules, with native-first BroadcastReceiver updates and SharedPreferences
 * action queueing so Pause/Resume/Finish work instantaneously even when the WebView is frozen.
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

        val posted = persistAndPostFromJs(context, payload)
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
        val posted = persistAndPostFromJs(context, payload)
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
        val posted = persistAndPostFromJs(context, payload.copy(isPaused = true))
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
        val posted = persistAndPostFromJs(context, payload.copy(isPaused = false))
        resolvePostResult(call, posted = posted, permissionGranted = true)
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        cancelNotification(context)
        clearActiveNotificationState(context)
        clearPendingAction(context)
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
    fun consumePendingAction(call: PluginCall) {
        val record = readAndClearPendingAction(context)
        val result = JSObject()
        if (record == null) {
            result.put("hasPending", false)
            call.resolve(result)
            return
        }
        result.put("hasPending", true)
        result.put("action", record.action)
        result.put("actionAtMs", record.actionAtMs)
        if (record.sessionId != null) {
            result.put("sessionId", record.sessionId)
        }
        result.put("isPaused", record.isPaused)
        result.put("isCountdown", record.isCountdown)
        result.put("remainingMs", record.remainingMs)
        result.put("elapsedMs", record.elapsedMs)
        result.put("targetEndMs", record.targetEndMs)
        result.put("startTimeMs", record.startTimeMs)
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
                        subject = null,
                        title = "LockIn 27",
                        text = "50/10 Focus · Locked in",
                        modeLabel = "50/10 Focus · Locked in",
                        shortLabel = null,
                        isCountdown = true,
                        isPaused = false,
                        startTimeMs = now,
                        targetEndMs = now + 50L * 60L * 1000L,
                        accentColorHex = HEX_SUBJECT_FALLBACK,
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
        val subject = call.getString("subject")?.trim()?.takeUnless { it.isEmpty() }
        val rawTitle = call.getString("title")?.trim()?.trimEnd('-', '–', '—', '·', ' ') ?: ""
        val title = rawTitle.ifEmpty { "LockIn 27" }
        val text = call.getString("text")?.trim().takeUnless { it.isNullOrEmpty() } ?: "Focus session"
        val existingState = readActiveNotificationState(context)
        val explicitModeLabel = call.getString("modeLabel")?.trim()?.takeUnless { it.isEmpty() }
        val modeLabel = explicitModeLabel
            ?: if (!defaultPaused && !text.startsWith("Paused", ignoreCase = true) && !text.equals("Time's up", ignoreCase = true)) {
                text
            } else {
                existingState?.modeLabel ?: "Focus · Locked in"
            }
        val rawShort = call.getString("shortLabel")?.trim()?.takeUnless { it.isEmpty() }
        val shortLabel = rawShort?.let { sanitizeShortCriticalLabel(it) }
        val mode = call.getString("mode")?.trim()?.lowercase() ?: "stopwatch"
        val isCountdown = mode == "countdown"
        val isPaused = call.getBoolean("isPaused", defaultPaused) ?: defaultPaused
        val now = System.currentTimeMillis()
        val startTimeMs = readEpochMs(call, "startTimeMs", "startedAtEpochMs") ?: now
        val targetEndMs = readEpochMs(call, "targetEndMs", "endTimeEpochMs") ?: now
        val sessionId = call.getString("sessionId")?.trim().takeUnless { it.isNullOrEmpty() }
        val accentColorHex = resolveSubjectAccentColorHex(subject, title)

        return StudyNotificationPayload(
            sessionId = sessionId,
            subject = subject,
            title = title,
            text = text,
            modeLabel = modeLabel,
            shortLabel = shortLabel,
            isCountdown = isCountdown,
            isPaused = isPaused,
            startTimeMs = startTimeMs,
            targetEndMs = targetEndMs,
            accentColorHex = accentColorHex,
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

    private fun emitActionRecordToJs(record: PendingActionRecord) {
        val data = JSObject()
        data.put("action", record.action)
        data.put("actionAtMs", record.actionAtMs)
        if (record.sessionId != null) {
            data.put("sessionId", record.sessionId)
        }
        data.put("isPaused", record.isPaused)
        data.put("isCountdown", record.isCountdown)
        data.put("remainingMs", record.remainingMs)
        data.put("elapsedMs", record.elapsedMs)
        data.put("targetEndMs", record.targetEndMs)
        data.put("startTimeMs", record.startTimeMs)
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
        val subject: String?,
        val title: String,
        val text: String,
        val modeLabel: String,
        val shortLabel: String?,
        val isCountdown: Boolean,
        val isPaused: Boolean,
        val startTimeMs: Long,
        val targetEndMs: Long,
        val accentColorHex: String,
    )

    private data class StoredNotifState(
        val isActive: Boolean,
        val isPaused: Boolean,
        val isCountdown: Boolean,
        val sessionId: String?,
        val subject: String?,
        val title: String,
        val modeLabel: String,
        val accentColorHex: String,
        val remainingMs: Long,
        val elapsedMs: Long,
        val targetEndMs: Long,
        val startTimeMs: Long,
        val updatedAtMs: Long,
    )

    private data class PendingActionRecord(
        val action: String,
        val actionAtMs: Long,
        val sessionId: String?,
        val isPaused: Boolean,
        val isCountdown: Boolean,
        val remainingMs: Long,
        val elapsedMs: Long,
        val targetEndMs: Long,
        val startTimeMs: Long,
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

        // Distinct request codes so Android never recycles stale PendingIntent extras/actions
        private const val REQ_OPEN_APP = 1000
        private const val REQ_PAUSE = 1001
        private const val REQ_RESUME = 1002
        private const val REQ_FINISH = 1003
        private const val REQ_DISMISS = 1004

        private const val EVENT_NOTIFICATION_ACTION = "studyNotificationAction"
        private const val ACTION_OPEN_STUDY_JS = "open_study"
        private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"
        private const val EXTRA_SHORT_CRITICAL_TEXT = "android.shortCriticalText"
        private const val ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS =
            "android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS"

        private const val PREFS_NAME = "lockin_study_notif"
        private const val LEGACY_PREFS_NAME = "lockin27_study_notif_prefs"
        private const val KEY_PERMISSION_PROMPTED = "study_notif_permission_prompted"

        private const val KEY_IS_ACTIVE = "isActive"
        private const val KEY_IS_PAUSED = "isPaused"
        private const val KEY_IS_COUNTDOWN = "isCountdown"
        private const val KEY_SESSION_ID = "sessionId"
        private const val KEY_SUBJECT = "subject"
        private const val KEY_TITLE = "title"
        private const val KEY_MODE_LABEL = "modeLabel"
        private const val KEY_ACCENT_COLOR_HEX = "accentColorHex"
        private const val KEY_REMAINING_MS = "remainingMs"
        private const val KEY_ELAPSED_MS = "elapsedMs"
        private const val KEY_TARGET_END_MS = "targetEndMs"
        private const val KEY_START_TIME_MS = "startTimeMs"
        private const val KEY_UPDATED_AT_MS = "updatedAtMs"

        private const val KEY_PENDING_ACTION = "lastAction"
        private const val KEY_PENDING_ACTION_AT_MS = "lastActionAtMs"
        private const val KEY_PENDING_SESSION_ID = "lastActionSessionId"
        private const val KEY_PENDING_IS_PAUSED = "lastActionIsPaused"
        private const val KEY_PENDING_IS_COUNTDOWN = "lastActionIsCountdown"
        private const val KEY_PENDING_REMAINING_MS = "lastActionRemainingMs"
        private const val KEY_PENDING_ELAPSED_MS = "lastActionElapsedMs"
        private const val KEY_PENDING_TARGET_END_MS = "lastActionTargetEndMs"
        private const val KEY_PENDING_START_TIME_MS = "lastActionStartTimeMs"
        private const val KEY_LAST_GENERATED_ACTION_AT_MS = "lastGeneratedActionAtMs"

        private const val API_LEVEL_ANDROID_16 = 36
        private const val MAX_SHORT_CRITICAL_CHARS = 6

        private const val HEX_SUBJECT_BIOLOGY = "#15803D"
        private const val HEX_SUBJECT_CHEMISTRY = "#2563EB"
        private const val HEX_SUBJECT_PHYSICS = "#D97706"
        private const val HEX_SUBJECT_FALLBACK = "#3F3F46"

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

        /**
         * Native-first PAUSE handler: computes remaining/elapsed immediately from SharedPreferences,
         * updates stored state, re-posts the paused notification instantaneously (even if WebView
         * is frozen or killed), and queues the timestamped action for WebView reconciliation.
         */
        fun handleNativePause(context: Context, sessionId: String?) {
            val now = System.currentTimeMillis()
            val actionAtMs = nextMonotonicActionTimestamp(context, now)
            val existing = readActiveNotificationState(context)

            if (existing != null && existing.isActive) {
                val nextRemainingMs = if (existing.isCountdown) {
                    if (existing.isPaused) existing.remainingMs else maxOf(0L, existing.targetEndMs - now)
                } else {
                    0L
                }
                val nextElapsedMs = if (!existing.isCountdown) {
                    if (existing.isPaused) existing.elapsedMs else maxOf(0L, now - existing.startTimeMs)
                } else {
                    existing.elapsedMs
                }

                val updated = existing.copy(
                    isPaused = true,
                    remainingMs = nextRemainingMs,
                    elapsedMs = nextElapsedMs,
                    updatedAtMs = now,
                )
                saveActiveNotificationState(context, updated)

                val isTimeUp = updated.isCountdown && nextRemainingMs <= 1000L
                val pausedText = when {
                    isTimeUp -> "Time's up"
                    updated.isCountdown -> "Paused · ${formatClockMs(nextRemainingMs)}"
                    else -> "Paused · ${formatClockMs(nextElapsedMs)}"
                }
                val payload = StudyNotificationPayload(
                    sessionId = updated.sessionId ?: sessionId,
                    subject = updated.subject,
                    title = updated.title,
                    text = pausedText,
                    modeLabel = updated.modeLabel,
                    shortLabel = if (isTimeUp) "Done" else "Paused",
                    isCountdown = updated.isCountdown,
                    isPaused = true,
                    startTimeMs = updated.startTimeMs,
                    targetEndMs = updated.targetEndMs,
                    accentColorHex = updated.accentColorHex,
                )
                postStudyNotification(context, payload, now)

                val record = PendingActionRecord(
                    action = "pause",
                    actionAtMs = actionAtMs,
                    sessionId = updated.sessionId ?: sessionId,
                    isPaused = true,
                    isCountdown = updated.isCountdown,
                    remainingMs = nextRemainingMs,
                    elapsedMs = nextElapsedMs,
                    targetEndMs = updated.targetEndMs,
                    startTimeMs = updated.startTimeMs,
                )
                savePendingAction(context, record)
                activeInstance?.get()?.emitActionRecordToJs(record)
                return
            }

            // Fallback when no stored state exists
            val fallbackRecord = PendingActionRecord(
                action = "pause",
                actionAtMs = actionAtMs,
                sessionId = sessionId,
                isPaused = true,
                isCountdown = false,
                remainingMs = 0L,
                elapsedMs = 0L,
                targetEndMs = now,
                startTimeMs = now,
            )
            savePendingAction(context, fallbackRecord)
            activeInstance?.get()?.emitActionRecordToJs(fallbackRecord)
        }

        /**
         * Native-first RESUME handler: computes fresh targetEndMs / startTimeMs from saved
         * remainingMs / elapsedMs, updates SharedPreferences, re-posts the live ticking notification
         * instantaneously (even if WebView is frozen or killed), and queues action for WebView sync.
         */
        fun handleNativeResume(context: Context, sessionId: String?) {
            val now = System.currentTimeMillis()
            val actionAtMs = nextMonotonicActionTimestamp(context, now)
            val existing = readActiveNotificationState(context)

            if (existing != null && existing.isActive) {
                val nextTargetEndMs = if (existing.isCountdown) {
                    if (existing.isPaused) now + maxOf(0L, existing.remainingMs) else existing.targetEndMs
                } else {
                    existing.targetEndMs
                }
                val nextStartTimeMs = if (!existing.isCountdown) {
                    if (existing.isPaused) now - maxOf(0L, existing.elapsedMs) else minOf(existing.startTimeMs, now)
                } else {
                    existing.startTimeMs
                }
                val effectiveRemainingMs = if (existing.isCountdown) maxOf(0L, nextTargetEndMs - now) else 0L
                val effectiveElapsedMs = if (!existing.isCountdown) maxOf(0L, now - nextStartTimeMs) else existing.elapsedMs
                val isTimeUp = existing.isCountdown && effectiveRemainingMs <= 1000L

                val updated = existing.copy(
                    isPaused = isTimeUp,
                    remainingMs = effectiveRemainingMs,
                    elapsedMs = effectiveElapsedMs,
                    targetEndMs = nextTargetEndMs,
                    startTimeMs = nextStartTimeMs,
                    updatedAtMs = now,
                )
                saveActiveNotificationState(context, updated)

                val payload = StudyNotificationPayload(
                    sessionId = updated.sessionId ?: sessionId,
                    subject = updated.subject,
                    title = updated.title,
                    text = if (isTimeUp) "Time's up" else updated.modeLabel,
                    modeLabel = updated.modeLabel,
                    shortLabel = if (isTimeUp) "Done" else null,
                    isCountdown = updated.isCountdown,
                    isPaused = isTimeUp,
                    startTimeMs = nextStartTimeMs,
                    targetEndMs = nextTargetEndMs,
                    accentColorHex = updated.accentColorHex,
                )
                postStudyNotification(context, payload, now)

                val record = PendingActionRecord(
                    action = "resume",
                    actionAtMs = actionAtMs,
                    sessionId = updated.sessionId ?: sessionId,
                    isPaused = isTimeUp,
                    isCountdown = updated.isCountdown,
                    remainingMs = effectiveRemainingMs,
                    elapsedMs = effectiveElapsedMs,
                    targetEndMs = nextTargetEndMs,
                    startTimeMs = nextStartTimeMs,
                )
                savePendingAction(context, record)
                activeInstance?.get()?.emitActionRecordToJs(record)
                return
            }

            val fallbackRecord = PendingActionRecord(
                action = "resume",
                actionAtMs = actionAtMs,
                sessionId = sessionId,
                isPaused = false,
                isCountdown = false,
                remainingMs = 0L,
                elapsedMs = 0L,
                targetEndMs = now,
                startTimeMs = now,
            )
            savePendingAction(context, fallbackRecord)
            activeInstance?.get()?.emitActionRecordToJs(fallbackRecord)
        }

        /**
         * Native-first FINISH handler: marks isActive = false, cancels notification immediately,
         * clears stored active state, and queues finish action with exact timestamps for WebView commit.
         */
        fun handleNativeFinish(context: Context, sessionId: String?) {
            val now = System.currentTimeMillis()
            val actionAtMs = nextMonotonicActionTimestamp(context, now)
            val existing = readActiveNotificationState(context)

            val finalRemainingMs = if (existing != null && existing.isCountdown) {
                if (existing.isPaused) existing.remainingMs else maxOf(0L, existing.targetEndMs - now)
            } else {
                0L
            }
            val finalElapsedMs = if (existing != null && !existing.isCountdown) {
                if (existing.isPaused) existing.elapsedMs else maxOf(0L, now - existing.startTimeMs)
            } else {
                existing?.elapsedMs ?: 0L
            }

            cancelNotification(context)
            clearActiveNotificationState(context)
            currentSessionId = null
            dismissedSessionId = null

            val record = PendingActionRecord(
                action = "finish",
                actionAtMs = actionAtMs,
                sessionId = existing?.sessionId ?: sessionId,
                isPaused = true,
                isCountdown = existing?.isCountdown ?: false,
                remainingMs = finalRemainingMs,
                elapsedMs = finalElapsedMs,
                targetEndMs = existing?.targetEndMs ?: now,
                startTimeMs = existing?.startTimeMs ?: now,
            )
            savePendingAction(context, record)
            activeInstance?.get()?.emitActionRecordToJs(record)
        }

        fun handleNativeDismissed(context: Context, sessionId: String?) {
            val now = System.currentTimeMillis()
            val actionAtMs = nextMonotonicActionTimestamp(context, now)
            dismissedSessionId = sessionId ?: currentSessionId
            val existing = readActiveNotificationState(context)
            val record = PendingActionRecord(
                action = "dismissed",
                actionAtMs = actionAtMs,
                sessionId = existing?.sessionId ?: sessionId,
                isPaused = existing?.isPaused ?: false,
                isCountdown = existing?.isCountdown ?: false,
                remainingMs = existing?.remainingMs ?: 0L,
                elapsedMs = existing?.elapsedMs ?: 0L,
                targetEndMs = existing?.targetEndMs ?: now,
                startTimeMs = existing?.startTimeMs ?: now,
            )
            savePendingAction(context, record)
            activeInstance?.get()?.emitActionRecordToJs(record)
        }

        fun cancelNotification(context: Context) {
            runCatching {
                NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
            }
        }

        private fun persistAndPostFromJs(
            context: Context,
            payload: StudyNotificationPayload,
        ): Boolean {
            val now = System.currentTimeMillis()
            val remainingMs = if (payload.isCountdown) {
                maxOf(0L, payload.targetEndMs - now)
            } else {
                0L
            }
            val elapsedMs = if (!payload.isCountdown) {
                maxOf(0L, now - minOf(payload.startTimeMs, now))
            } else {
                0L
            }

            saveActiveNotificationState(
                context,
                StoredNotifState(
                    isActive = true,
                    isPaused = payload.isPaused,
                    isCountdown = payload.isCountdown,
                    sessionId = payload.sessionId,
                    subject = payload.subject,
                    title = payload.title,
                    modeLabel = payload.modeLabel,
                    accentColorHex = payload.accentColorHex,
                    remainingMs = remainingMs,
                    elapsedMs = elapsedMs,
                    targetEndMs = payload.targetEndMs,
                    startTimeMs = minOf(payload.startTimeMs, now),
                    updatedAtMs = now,
                ),
            )
            return postStudyNotification(context, payload, now)
        }

        private fun saveActiveNotificationState(context: Context, state: StoredNotifState) {
            runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(KEY_IS_ACTIVE, state.isActive)
                    .putBoolean(KEY_IS_PAUSED, state.isPaused)
                    .putBoolean(KEY_IS_COUNTDOWN, state.isCountdown)
                    .putString(KEY_SESSION_ID, state.sessionId)
                    .putString(KEY_SUBJECT, state.subject)
                    .putString(KEY_TITLE, state.title)
                    .putString(KEY_MODE_LABEL, state.modeLabel)
                    .putString(KEY_ACCENT_COLOR_HEX, state.accentColorHex)
                    .putLong(KEY_REMAINING_MS, state.remainingMs)
                    .putLong(KEY_ELAPSED_MS, state.elapsedMs)
                    .putLong(KEY_TARGET_END_MS, state.targetEndMs)
                    .putLong(KEY_START_TIME_MS, state.startTimeMs)
                    .putLong(KEY_UPDATED_AT_MS, state.updatedAtMs)
                    .apply()
            }
        }

        private fun readActiveNotificationState(context: Context): StoredNotifState? {
            return runCatching {
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val isActive = prefs.getBoolean(KEY_IS_ACTIVE, false)
                if (!isActive) return null
                StoredNotifState(
                    isActive = true,
                    isPaused = prefs.getBoolean(KEY_IS_PAUSED, false),
                    isCountdown = prefs.getBoolean(KEY_IS_COUNTDOWN, false),
                    sessionId = prefs.getString(KEY_SESSION_ID, null),
                    subject = prefs.getString(KEY_SUBJECT, null),
                    title = prefs.getString(KEY_TITLE, null) ?: "LockIn 27",
                    modeLabel = prefs.getString(KEY_MODE_LABEL, null) ?: "Focus · Locked in",
                    accentColorHex = prefs.getString(KEY_ACCENT_COLOR_HEX, null) ?: HEX_SUBJECT_FALLBACK,
                    remainingMs = prefs.getLong(KEY_REMAINING_MS, 0L),
                    elapsedMs = prefs.getLong(KEY_ELAPSED_MS, 0L),
                    targetEndMs = prefs.getLong(KEY_TARGET_END_MS, 0L),
                    startTimeMs = prefs.getLong(KEY_START_TIME_MS, 0L),
                    updatedAtMs = prefs.getLong(KEY_UPDATED_AT_MS, 0L),
                )
            }.getOrNull()
        }

        private fun clearActiveNotificationState(context: Context) {
            runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(KEY_IS_ACTIVE, false)
                    .remove(KEY_IS_PAUSED)
                    .remove(KEY_IS_COUNTDOWN)
                    .remove(KEY_SESSION_ID)
                    .remove(KEY_SUBJECT)
                    .remove(KEY_TITLE)
                    .remove(KEY_MODE_LABEL)
                    .remove(KEY_ACCENT_COLOR_HEX)
                    .remove(KEY_REMAINING_MS)
                    .remove(KEY_ELAPSED_MS)
                    .remove(KEY_TARGET_END_MS)
                    .remove(KEY_START_TIME_MS)
                    .remove(KEY_UPDATED_AT_MS)
                    .apply()
            }
        }

        private fun nextMonotonicActionTimestamp(context: Context, nowMs: Long): Long {
            val prefs = runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            }.getOrNull() ?: return nowMs
            val prev = prefs.getLong(KEY_LAST_GENERATED_ACTION_AT_MS, 0L)
            val next = if (nowMs > prev) nowMs else prev + 1L
            prefs.edit().putLong(KEY_LAST_GENERATED_ACTION_AT_MS, next).apply()
            return next
        }

        private fun savePendingAction(context: Context, record: PendingActionRecord) {
            runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_PENDING_ACTION, record.action)
                    .putLong(KEY_PENDING_ACTION_AT_MS, record.actionAtMs)
                    .putString(KEY_PENDING_SESSION_ID, record.sessionId)
                    .putBoolean(KEY_PENDING_IS_PAUSED, record.isPaused)
                    .putBoolean(KEY_PENDING_IS_COUNTDOWN, record.isCountdown)
                    .putLong(KEY_PENDING_REMAINING_MS, record.remainingMs)
                    .putLong(KEY_PENDING_ELAPSED_MS, record.elapsedMs)
                    .putLong(KEY_PENDING_TARGET_END_MS, record.targetEndMs)
                    .putLong(KEY_PENDING_START_TIME_MS, record.startTimeMs)
                    .apply()
            }
        }

        private fun readAndClearPendingAction(context: Context): PendingActionRecord? {
            return runCatching {
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val action = prefs.getString(KEY_PENDING_ACTION, null)?.trim()
                val actionAtMs = prefs.getLong(KEY_PENDING_ACTION_AT_MS, 0L)
                if (action.isNullOrEmpty() || actionAtMs <= 0L) return null
                val record = PendingActionRecord(
                    action = action,
                    actionAtMs = actionAtMs,
                    sessionId = prefs.getString(KEY_PENDING_SESSION_ID, null),
                    isPaused = prefs.getBoolean(KEY_PENDING_IS_PAUSED, false),
                    isCountdown = prefs.getBoolean(KEY_PENDING_IS_COUNTDOWN, false),
                    remainingMs = prefs.getLong(KEY_PENDING_REMAINING_MS, 0L),
                    elapsedMs = prefs.getLong(KEY_PENDING_ELAPSED_MS, 0L),
                    targetEndMs = prefs.getLong(KEY_PENDING_TARGET_END_MS, 0L),
                    startTimeMs = prefs.getLong(KEY_PENDING_START_TIME_MS, 0L),
                )
                clearPendingAction(context)
                record
            }.getOrNull()
        }

        private fun clearPendingAction(context: Context) {
            runCatching {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .remove(KEY_PENDING_ACTION)
                    .remove(KEY_PENDING_ACTION_AT_MS)
                    .remove(KEY_PENDING_SESSION_ID)
                    .remove(KEY_PENDING_IS_PAUSED)
                    .remove(KEY_PENDING_IS_COUNTDOWN)
                    .remove(KEY_PENDING_REMAINING_MS)
                    .remove(KEY_PENDING_ELAPSED_MS)
                    .remove(KEY_PENDING_TARGET_END_MS)
                    .remove(KEY_PENDING_START_TIME_MS)
                    .apply()
            }
        }

        private fun formatClockMs(ms: Long): String {
            val totalSeconds = maxOf(0L, ms / 1000L)
            val hours = totalSeconds / 3600L
            val minutes = (totalSeconds % 3600L) / 60L
            val seconds = totalSeconds % 60L
            return if (hours > 0L) {
                String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
            } else {
                String.format(Locale.US, "%02d:%02d", minutes, seconds)
            }
        }

        private fun resolveSubjectAccentColorHex(subject: String?, title: String): String {
            val key = (subject ?: title).trim().lowercase(Locale.US)
            return when {
                key.startsWith("bio") -> HEX_SUBJECT_BIOLOGY
                key.startsWith("chem") -> HEX_SUBJECT_CHEMISTRY
                key.startsWith("phys") -> HEX_SUBJECT_PHYSICS
                else -> HEX_SUBJECT_FALLBACK
            }
        }

        private fun parseAccentColorInt(hex: String, subject: String?, title: String): Int {
            return runCatching {
                Color.parseColor(hex)
            }.getOrElse {
                runCatching {
                    Color.parseColor(resolveSubjectAccentColorHex(subject, title))
                }.getOrDefault(0xFF3F3F46.toInt())
            }
        }

        private fun sanitizeShortCriticalLabel(raw: String): String {
            val cleaned = raw.trim().replace(Regex("\\s+"), " ")
            if (cleaned.isEmpty()) return "Paused"
            return if (cleaned.length <= MAX_SHORT_CRITICAL_CHARS) {
                cleaned
            } else {
                cleaned.substring(0, MAX_SHORT_CRITICAL_CHARS).trim()
            }
        }

        private fun wasPermissionAlreadyPrompted(context: Context): Boolean {
            return runCatching {
                val current = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .getBoolean(KEY_PERMISSION_PROMPTED, false)
                if (current) return true
                context.getSharedPreferences(LEGACY_PREFS_NAME, Context.MODE_PRIVATE)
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

            // Determine chronometer state strictly so countdown NEVER ticks into negative values (e.g. -00:07)
            var effectiveText = payload.text
            var useChronometer = false
            var chronometerCountDown = false
            var whenMs = nowMs
            var isTimeUp = false

            if (payload.isPaused) {
                useChronometer = false
                isTimeUp = effectiveText.equals("Time's up", ignoreCase = true)
            } else if (payload.isCountdown) {
                val remainingMs = payload.targetEndMs - nowMs
                if (remainingMs > 1000L) {
                    useChronometer = true
                    chronometerCountDown = true
                    whenMs = payload.targetEndMs
                } else {
                    useChronometer = false
                    effectiveText = "Time's up"
                    isTimeUp = true
                }
            } else {
                // Stopwatch / count-up mode: clamp startTimeMs <= nowMs so elapsed time is never negative
                val safeStartMs = minOf(payload.startTimeMs, nowMs)
                useChronometer = true
                chronometerCountDown = false
                whenMs = safeStartMs
            }

            // While running, omit shortCriticalText so the live chronometer renders in the status bar pill & Now Bar.
            // Only populate shortCriticalText when paused ("Paused") or finished ("Done").
            val shortCriticalText: String? = when {
                useChronometer -> null
                isTimeUp -> "Done"
                else -> payload.shortLabel ?: "Paused"
            }

            // Two non-breaking spaces before active chronometer digits (prevents cramped "Physics20:13"
            // without Android trimming the gap or showing a dangling dot on the Samsung Now Bar)
            val displayTitle = if (useChronometer) {
                "${payload.title}\u00A0\u00A0"
            } else {
                payload.title
            }

            val accentColor = parseAccentColorInt(payload.accentColorHex, payload.subject, payload.title)

            val builderExtras = Bundle().apply {
                if (Build.VERSION.SDK_INT >= API_LEVEL_ANDROID_16) {
                    putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true)
                    if (shortCriticalText != null) {
                        putString(EXTRA_SHORT_CRITICAL_TEXT, shortCriticalText)
                    }
                }
            }

            // Standard NotificationCompat.Builder ONLY (no custom RemoteViews; colorized=false; groupSummary=false)
            val builder = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_lockin27)
                .setColor(accentColor)
                .setColorized(false)
                .setContentTitle(displayTitle)
                .setContentText(effectiveText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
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
                if (shortCriticalText != null) {
                    notification.extras.putString(EXTRA_SHORT_CRITICAL_TEXT, shortCriticalText)
                } else {
                    notification.extras.remove(EXTRA_SHORT_CRITICAL_TEXT)
                }
            }

            return notification
        }

        private fun postStudyNotification(
            context: Context,
            payload: StudyNotificationPayload,
            nowMs: Long = System.currentTimeMillis(),
        ): Boolean {
            if (!areNotificationsEffectivelyEnabled(context)) return false
            ensureSilentChannel(context)

            val notification = buildStudyNotification(context, payload, nowMs)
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
            val intent = Intent(action).apply {
                component = ComponentName(context, StudyNotificationActionReceiver::class.java)
                setPackage(context.packageName)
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
