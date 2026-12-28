package com.vniglass.keyboard

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue

object SoftGlassStyle {
    fun dp(ctx: Context, v: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.resources.displayMetrics).toInt()

    fun dockBackground(ctx: Context, prefs: Prefs): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val alpha = (prefs.glassOpacity * 255 / 100).coerceIn(145, 250)
        val color = if (isDark) {
            Color.argb(alpha, 18, 23, 34)
        } else {
            // Crisp bright frosted white-ice surface so it stays clean & legible over dark apps
            Color.argb(alpha, 245, 248, 253)
        }
        return GradientDrawable().apply {
            setColor(color)
        }
    }

    fun prismaticTopRim(ctx: Context, prefs: Prefs): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val colors = if (isDark) {
            intArrayOf(
                Color.argb(35, 255, 255, 255),
                Color.argb(170, 56, 189, 248),
                Color.argb(210, 255, 255, 255),
                Color.argb(165, 167, 139, 250),
                Color.argb(35, 255, 255, 255)
            )
        } else {
            intArrayOf(
                Color.argb(50, 255, 255, 255),
                Color.argb(165, 125, 211, 252),
                Color.argb(245, 255, 255, 255),
                Color.argb(160, 196, 181, 253),
                Color.argb(50, 255, 255, 255)
            )
        }
        return GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, colors)
    }

    fun keyDrawable(
        ctx: Context,
        prefs: Prefs,
        isFn: Boolean = false,
        isAccent: Boolean = false,
        isPressed: Boolean = false
    ): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 11f).toFloat()
        val kAlpha = (prefs.keyOpacity * 255 / 100).coerceIn(165, 255)
        val strokeW = dp(ctx, 1f).coerceAtLeast(1)

        if (isAccent) {
            val colors = if (isPressed) {
                intArrayOf(Color.parseColor("#3B82F6"), Color.parseColor("#1D4ED8"))
            } else {
                intArrayOf(Color.parseColor("#5298FF"), Color.parseColor("#2563EB"))
            }
            return GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(120, 255, 255, 255))
            }
        }

        return if (isDark) {
            val topA = when {
                isPressed -> (kAlpha * 0.44f).toInt().coerceAtMost(255)
                isFn -> (kAlpha * 0.18f).toInt()
                else -> (kAlpha * 0.27f).toInt()
            }
            val botA = when {
                isPressed -> (kAlpha * 0.28f).toInt().coerceAtMost(255)
                isFn -> (kAlpha * 0.10f).toInt()
                else -> (kAlpha * 0.16f).toInt()
            }
            GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.argb(topA, 255, 255, 255), Color.argb(botA, 226, 232, 240))
            ).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(if (isPressed && prefs.softScatter) 150 else 65, 255, 255, 255))
            }
        } else {
            val colors = when {
                isPressed -> intArrayOf(
                    Color.argb(252, 219, 234, 254),
                    Color.argb(246, 191, 219, 254)
                )
                isFn -> intArrayOf(
                    Color.argb((kAlpha * 0.92f).toInt().coerceAtMost(255), 229, 236, 248),
                    Color.argb((kAlpha * 0.86f).toInt().coerceAtMost(255), 216, 226, 242)
                )
                else -> intArrayOf(
                    Color.argb(kAlpha.coerceAtLeast(242), 255, 255, 255),
                    Color.argb((kAlpha * 0.96f).toInt().coerceAtLeast(234), 250, 252, 255)
                )
            }
            val strokeColor = if (isPressed && prefs.softScatter) {
                Color.argb(185, 59, 130, 246)
            } else {
                // Subtle cool border so pure white keys stay crisp & well-separated on bright light glass
                Color.argb(34, 15, 23, 42)
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, strokeColor)
            }
        }
    }

    fun popupDrawable(ctx: Context, prefs: Prefs): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 16f).toFloat()
        val colors = if (isDark) {
            intArrayOf(Color.argb(250, 34, 42, 60), Color.argb(246, 22, 28, 42))
        } else {
            intArrayOf(Color.argb(254, 255, 255, 255), Color.argb(250, 244, 248, 255))
        }
        return GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
            cornerRadius = radius
            setStroke(
                dp(ctx, 1f).coerceAtLeast(1),
                if (isDark) Color.argb(75, 255, 255, 255) else Color.argb(45, 15, 23, 42)
            )
        }
    }

    fun spacebarDrawable(ctx: Context, prefs: Prefs, isPressed: Boolean = false): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 11f).toFloat()
        val strokeW = dp(ctx, 1.2f).coerceAtLeast(1)
        return if (isDark) {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(125, 59, 130, 246), Color.argb(85, 37, 99, 235))
            } else {
                intArrayOf(Color.argb(82, 59, 130, 246), Color.argb(50, 37, 99, 235))
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(190, 96, 165, 250))
            }
        } else {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(240, 206, 226, 255), Color.argb(228, 186, 214, 254))
            } else {
                intArrayOf(Color.argb(232, 228, 240, 255), Color.argb(220, 214, 232, 255))
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.parseColor("#3B82F6"))
            }
        }
    }

    fun textColor(ctx: Context, prefs: Prefs): Int =
        if (prefs.isDarkActive(ctx)) Color.parseColor("#F8FAFC") else Color.parseColor("#0B1220")

    fun subTextColor(ctx: Context, prefs: Prefs): Int =
        if (prefs.isDarkActive(ctx)) Color.parseColor("#94A3B8") else Color.parseColor("#475569")
}
