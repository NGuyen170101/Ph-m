package com.vniglass.keyboard

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.HapticFeedbackConstants
import android.view.View

/**
 * Low-latency async haptic engine optimized for Xiaomi X-Axis LRA & Android 15/16 (HyperOS 4).
 * Uses VibrationAttributes.USAGE_ALARM in bypass mode because USAGE_ALARM is in AOSP's
 * BACKGROUND_PROCESS_USAGE_ALLOWLIST (never dropped as IGNORED_BACKGROUND when the IME
 * is not the foreground TOP activity) and bypasses system HAPTIC_FEEDBACK_ENABLED = 0.
 */
object HapticHelper {
    private const val MSG_VIBRATE = 1
    private const val MIN_GAP_MS = 10L

    private val workerThread = HandlerThread("NKeyboard-Haptic", Process.THREAD_PRIORITY_URGENT_DISPLAY).apply {
        isDaemon = true
        start()
    }
    private val workerHandler = Handler(workerThread.looper)

    @Volatile
    private var cachedVibrator: Vibrator? = null

    @Volatile
    private var lastTriggerUptimeMs: Long = 0L

    @Volatile
    private var cachedLowTickSupported: Boolean? = null

    private data class HapticRequest(
        val appContext: Context,
        val durMs: Long,
        val rawAmp: Int,
        val bypassTouchSetting: Boolean,
        val lraCrisp: Boolean
    )

    private fun getVibrator(context: Context, forceRefresh: Boolean = false): Vibrator? {
        if (!forceRefresh) cachedVibrator?.let { return it }
        return try {
            val v = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (context.applicationContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.applicationContext.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            cachedVibrator = v
            v
        } catch (_: Throwable) {
            cachedVibrator = null
            null
        }
    }

    fun tap(view: View?, context: Context, prefs: Prefs, force: Boolean = false) {
        if (!force && !prefs.hapticEnabled) return

        val now = SystemClock.uptimeMillis()
        if (!force && (now - lastTriggerUptimeMs) < MIN_GAP_MS) return
        lastTriggerUptimeMs = now

        val appCtx = context.applicationContext
        val dur = prefs.hapticDurationMs.toLong().coerceIn(2L, 40L)
        val amp = prefs.hapticStrength.coerceIn(1, 255)
        val bypass = prefs.hapticBypassSystem
        val lraCrisp = prefs.hapticLraCrisp

        if (bypass) {
            dispatchAsync(HapticRequest(appCtx, dur, amp, bypassTouchSetting = true, lraCrisp = lraCrisp))
            return
        }

        if (view != null) {
            view.isHapticFeedbackEnabled = true
            val handled = view.performHapticFeedback(
                HapticFeedbackConstants.KEYBOARD_TAP,
                HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
            )
            if (handled) return
        }

        dispatchAsync(HapticRequest(appCtx, dur, amp, bypassTouchSetting = false, lraCrisp = lraCrisp))
    }

    private fun dispatchAsync(req: HapticRequest) {
        workerHandler.removeCallbacksAndMessages(null)
        workerHandler.post {
            val ok = executeVibrate(req, forceRefresh = false)
            if (!ok) {
                executeVibrate(req, forceRefresh = true)
            }
        }
    }

    private fun executeVibrate(req: HapticRequest, forceRefresh: Boolean): Boolean {
        return try {
            val vibrator = getVibrator(req.appContext, forceRefresh) ?: return false
            if (!vibrator.hasVibrator()) return false

            val effect = buildEffect(vibrator, req.durMs, req.rawAmp, req.lraCrisp)

            when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                    // USAGE_ALARM stays alive permanently in background IME processes on Android 13-16 / HyperOS
                    // and works even when system Touch Feedback is OFF or phone is on Silent.
                    val usage = if (req.bypassTouchSetting) {
                        VibrationAttributes.USAGE_ALARM
                    } else {
                        VibrationAttributes.USAGE_TOUCH
                    }
                    val attrs = VibrationAttributes.Builder()
                        .setUsage(usage)
                        .build()
                    vibrator.vibrate(effect, attrs)
                    true
                }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O -> {
                    val audioAttrs = AudioAttributes.Builder()
                        .setUsage(
                            if (req.bypassTouchSetting) AudioAttributes.USAGE_ALARM
                            else AudioAttributes.USAGE_ASSISTANCE_SONIFICATION
                        )
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(effect, audioAttrs)
                    true
                }
                else -> {
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(req.durMs)
                    true
                }
            }
        } catch (_: Throwable) {
            cachedVibrator = null
            false
        }
    }

    private fun buildEffect(vibrator: Vibrator, durMs: Long, rawAmp: Int, lraCrisp: Boolean): VibrationEffect {
        if (lraCrisp && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val supported = cachedLowTickSupported ?: try {
                vibrator.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_LOW_TICK)
            } catch (_: Throwable) {
                false
            }.also { cachedLowTickSupported = it }

            if (supported) {
                val scale = (rawAmp / 255f).coerceIn(0.08f, 1.0f)
                return VibrationEffect.startComposition()
                    .addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, scale)
                    .compose()
            }
        }

        val amp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vibrator.hasAmplitudeControl()) {
            rawAmp
        } else {
            VibrationEffect.DEFAULT_AMPLITUDE
        }
        return VibrationEffect.createOneShot(durMs, amp)
    }
}
