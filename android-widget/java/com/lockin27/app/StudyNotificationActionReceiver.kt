package com.lockin27.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Handles silent notification shade / Live Updates action taps (Pause, Resume, Finish)
 * and user swipe-dismissal without launching unnecessary UI unless finishing the session.
 */
class StudyNotificationActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        val sessionId = intent.getStringExtra(StudyNotificationPlugin.EXTRA_SESSION_ID)

        when (action) {
            StudyNotificationPlugin.ACTION_PAUSE -> {
                StudyNotificationPlugin.dispatchNativeAction("pause", sessionId)
            }

            StudyNotificationPlugin.ACTION_RESUME -> {
                StudyNotificationPlugin.dispatchNativeAction("resume", sessionId)
            }

            StudyNotificationPlugin.ACTION_FINISH -> {
                StudyNotificationPlugin.cancelNotification(context)
                StudyNotificationPlugin.dispatchNativeAction("finish", sessionId)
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
                StudyNotificationPlugin.markSessionDismissed(sessionId)
                StudyNotificationPlugin.dispatchNativeAction("dismissed", sessionId)
            }
        }
    }
}
