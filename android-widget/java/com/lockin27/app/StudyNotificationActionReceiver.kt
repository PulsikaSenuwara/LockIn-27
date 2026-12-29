package com.lockin27.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Native-first BroadcastReceiver for LockIn 27 live study notification actions.
 * Immediately updates SharedPreferences and re-posts/cancels the Android 16 Live Update
 * notification without waiting for the WebView/JS thread, while queueing the timestamped
 * action for WebView reconciliation when active or resumed.
 */
class StudyNotificationActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        val sessionId = intent.getStringExtra(StudyNotificationPlugin.EXTRA_SESSION_ID)

        when (action) {
            StudyNotificationPlugin.ACTION_PAUSE -> {
                StudyNotificationPlugin.handleNativePause(context, sessionId)
            }

            StudyNotificationPlugin.ACTION_RESUME -> {
                StudyNotificationPlugin.handleNativeResume(context, sessionId)
            }

            StudyNotificationPlugin.ACTION_FINISH -> {
                StudyNotificationPlugin.handleNativeFinish(context, sessionId)
                // Bring MainActivity to foreground so the WebView commits and logs the session immediately
                val launchIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(
                        StudyNotificationPlugin.EXTRA_OPEN_TARGET,
                        StudyNotificationPlugin.OPEN_TARGET_STUDY_MODE,
                    )
                    putExtra(StudyNotificationPlugin.EXTRA_PENDING_ACTION, "finish")
                }
                runCatching { context.startActivity(launchIntent) }
            }

            StudyNotificationPlugin.ACTION_DISMISSED -> {
                StudyNotificationPlugin.handleNativeDismissed(context, sessionId)
            }
        }
    }
}
