package expo.modules.workoutworker.utils

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.util.Log
import androidx.annotation.DrawableRes
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE
import androidx.core.app.NotificationManagerCompat
import com.ajfg297.forza.workoutworker.AppConfiguration
import expo.modules.workoutworker.R
import expo.modules.workoutworker.WorkoutConstants.getLaunchAppAtWorkoutPagePendingIntent
import expo.modules.workoutworker.WorkoutConstants.getLiveUpdateDeleteIntent
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch


// Which stage of a rest break the timer is in, and the small icon that marks it in the notification
// (both the promoted Live Update chip and the plain notification on pre-Android-16 devices).
enum class RestWindow(@DrawableRes val icon: Int) {
    RESTING(R.drawable.hourglass_empty_24px),   // before the minimum rest is up
    READY(R.drawable.play_arrow_24px),          // between minimum and maximum rest
    DONE(R.drawable.check_24px);                 // past the maximum rest

    companion object {
        fun of(nowSecs: Long, minRestEndSecs: Long, maxRestEndSecs: Long): RestWindow = when {
            nowSecs < minRestEndSecs -> RESTING
            nowSecs < maxRestEndSecs -> READY
            else -> DONE
        }
    }
}


class WorkoutNotificationManager(private val context: Context) {

    companion object {
        const val PERSISTENT_NOTIFICATION_ID = 123
        const val REST_NOTIFICATION_ID = 1234

        const val PERSISTENT_CHANNEL_ID = "workout_channel"
        const val REST_CHANNEL_ID = "rest_channel"

        private const val REST_NOTIFICATION_LIFETIME_MS = 10_000L
    }

    private val headphoneAlertPlayer = HeadphoneAlertPlayer(context)

    private var clearRestJob: Job? = null

    // Set once the user swipes the Live Update away; from then on we stop requesting promotion so
    // Android doesn't revoke our permission for re-posting a dismissed promoted notification.
    @Volatile
    private var promotionDismissed = false

    fun onLiveUpdateDismissed() {
        promotionDismissed = true
    }

    fun resetPromotion() {
        promotionDismissed = false
    }

    // The user's accent, set on every notification we build so its icon and highlights follow the colour
    // picked in the app rather than the build-time vermilion. Null until the first message arrives, and
    // when a message doesn't carry one.
    @Volatile
    private var accentColor: Int? = null

    fun applyAppConfiguration(configuration: AppConfiguration) {
        accentColor = accentColorOf(configuration)
    }

    private fun accentColorOf(configuration: AppConfiguration): Int? {
        // The default colour follows the wallpaper on Android 12+, as the app does; system_accent1_600 is
        // the tone Material You uses for primary in light mode.
        if (configuration.accentFollowsWallpaper == true && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return context.getColor(android.R.color.system_accent1_600)
        }
        val hex = configuration.accentColor ?: return null
        return try {
            Color.parseColor(hex)
        } catch (e: IllegalArgumentException) {
            Log.w("WorkoutNotificationManager", "Ignoring unparseable accent colour $hex", e)
            null
        }
    }

    private fun NotificationCompat.Builder.withAccent(): NotificationCompat.Builder =
        apply { accentColor?.let { setColor(it) } }

    private fun canPromote(): Boolean =
        !promotionDismissed && NotificationManagerCompat.from(context).canPostPromotedNotifications()

    fun createWorkoutNotificationBuilder(promote: Boolean = true): NotificationCompat.Builder {
        return NotificationCompat.Builder(context, PERSISTENT_CHANNEL_ID)
            .setContentTitle("Forza")
            // Without this the notification defaults to VISIBILITY_PRIVATE and gets redacted to a
            // blank outline on a secure lock screen when "show sensitive content" is off.
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(context.getLaunchAppAtWorkoutPagePendingIntent())
            .setDeleteIntent(context.getLiveUpdateDeleteIntent())
            .setSmallIcon(R.drawable.fitness_center_24px)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setRequestPromotedOngoing(promote && canPromote())
            .withAccent()
    }

    // A promoted progress bar for the active timer. `partialThreshold` splits the bar into a min-rest
    // and max-rest segment with a point at the boundary; an indeterminate bar is used when the end is
    // unknowable (e.g. a distance cardio target) or already passed.
    fun timerProgressStyle(
        progress: Int,
        max: Int,
        partialThreshold: Int? = null,
        indeterminate: Boolean = false,
    ): NotificationCompat.ProgressStyle {
        if (indeterminate || max <= 0) {
            return NotificationCompat.ProgressStyle().setProgressIndeterminate(true)
        }
        val style = NotificationCompat.ProgressStyle().setProgress(progress.coerceIn(0, max))
        if (partialThreshold != null && partialThreshold in 1 until max) {
            style.setProgressSegments(
                listOf(
                    NotificationCompat.ProgressStyle.Segment(partialThreshold),
                    NotificationCompat.ProgressStyle.Segment(max - partialThreshold),
                )
            ).addProgressPoint(NotificationCompat.ProgressStyle.Point(partialThreshold))
        } else {
            style.setProgressSegments(listOf(NotificationCompat.ProgressStyle.Segment(max)))
        }
        return style
    }

    fun createRestNotificationBuilder(): NotificationCompat.Builder {
        return NotificationCompat.Builder(context, REST_CHANNEL_ID)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(context.getLaunchAppAtWorkoutPagePendingIntent())
            .setSmallIcon(R.drawable.fitness_center_24px)
            .setOngoing(false)
            .setSilent(false)
            .setOnlyAlertOnce(true)
            .withAccent()
    }


    fun notifyPersistent(notification: android.app.Notification) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.notify(PERSISTENT_NOTIFICATION_ID, notification)
    }

    // Posts a short-lived rest alert. Min and max rest alerts share an id, so the previous one is
    // cancelled first - otherwise setOnlyAlertOnce silences the second, and the first one's pending
    // clear would remove it early.
    fun notifyRest(notification: Notification) {
        val manager = context.getSystemService(NotificationManager::class.java)
        clearRestJob?.cancel()
        manager.cancel(REST_NOTIFICATION_ID)
        manager.notify(REST_NOTIFICATION_ID, notification)
        headphoneAlertPlayer.playIfSilenced()
        clearRestJob = MainScope().launch {
            delay(REST_NOTIFICATION_LIFETIME_MS)
            manager.cancel(REST_NOTIFICATION_ID)
        }
    }

    fun clearPersistentNotification() {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.cancel(PERSISTENT_NOTIFICATION_ID)
    }

    fun clearRestNotification() {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.cancel(REST_NOTIFICATION_ID)
    }
}
