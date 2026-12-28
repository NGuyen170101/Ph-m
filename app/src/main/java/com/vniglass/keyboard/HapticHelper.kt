package com.vniglass.keyboard

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.HapticFeedbackConstants
import android.view.View

object HapticHelper {
    @Volatile
    private var cachedVibrator: Vibrator? = null

    private fun getVibrator(context: Context): Vibrator? {
        cachedVibrator?.let { return it }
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
            null
        }
    }

    fun tap(view: View?, context: Context, prefs: Prefs, force: Boolean = false) {
        if (!force && !prefs.hapticEnabled) return

        // Mode 0 (default): Native WindowManager/IME haptic (matches Gboard/Laban Key on HyperOS & Android 13-15)
        if (!prefs.hapticCustomMotor && view != null) {
            view.isHapticFeedbackEnabled = true
            val handled = view.performHapticFeedback(
                HapticFeedbackConstants.KEYBOARD_TAP,
                HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
            )
            if (handled) return
        }

        // Custom motor mode or fallback when system haptic returns false
        val vibrated = vibrateMotor(context, prefs)
        if (!vibrated && view != null) {
            view.isHapticFeedbackEnabled = true
            view.performHapticFeedback(
                HapticFeedbackConstants.KEYBOARD_TAP,
                HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
            )
        }
    }

    fun vibrateMotor(context: Context, prefs: Prefs): Boolean {
        val dur = prefs.hapticDurationMs.toLong().coerceIn(5L, 60L)
        val rawAmp = prefs.hapticStrength.coerceIn(1, 255)
        return try {
            val vibrator = getVibrator(context) ?: return false
            if (!vibrator.hasVibrator()) return false

            val amp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vibrator.hasAmplitudeControl()) {
                rawAmp
            } else {
                VibrationEffect.DEFAULT_AMPLITUDE
            }

            when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                    val attrs = VibrationAttributes.Builder()
                        .setUsage(VibrationAttributes.USAGE_TOUCH)
                        .build()
                    vibrator.vibrate(VibrationEffect.createOneShot(dur, amp), attrs)
                    true
                }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O -> {
                    val audioAttrs = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(VibrationEffect.createOneShot(dur, amp), audioAttrs)
                    true
                }
                else -> {
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(dur)
                    true
                }
            }
        } catch (_: Throwable) {
            false
        }
    }
}
