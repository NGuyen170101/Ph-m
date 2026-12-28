package com.vniglass.keyboard

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue

object SoftGlassStyle {
    fun dp(ctx: Context, v: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.resources.displayMetrics).toInt()

    fun dockBackground(prefs: Prefs): GradientDrawable {
        val alpha = (prefs.glassOpacity * 255 / 100).coerceIn(115, 245)
        val color = if (prefs.darkTheme) {
            Color.argb(alpha, 20, 26, 38)
        } else {
            Color.argb(alpha, 236, 241, 250)
        }
        return GradientDrawable().apply {
            setColor(color)
        }
    }

    fun prismaticTopRim(prefs: Prefs): GradientDrawable {
        val colors = if (prefs.darkTheme) {
            intArrayOf(
                Color.argb(35, 255, 255, 255),
                Color.argb(170, 56, 189, 248),
                Color.argb(210, 255, 255, 255),
                Color.argb(165, 167, 139, 250),
                Color.argb(35, 255, 255, 255)
            )
        } else {
            intArrayOf(
                Color.argb(40, 255, 255, 255),
                Color.argb(185, 125, 211, 252),
                Color.argb(240, 255, 255, 255),
                Color.argb(180, 196, 181, 253),
                Color.argb(40, 255, 255, 255)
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
        val radius = dp(ctx, 11f).toFloat()
        val kAlpha = (prefs.keyOpacity * 255 / 100).coerceIn(140, 255)
        val strokeW = dp(ctx, 1f).coerceAtLeast(1)

        if (isAccent) {
            val colors = if (isPressed) {
                intArrayOf(Color.parseColor("#3B82F6"), Color.parseColor("#1D4ED8"))
            } else {
                intArrayOf(Color.parseColor("#5298FF"), Color.parseColor("#2563EB"))
            }
            return GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(110, 255, 255, 255))
            }
        }

        return if (prefs.darkTheme) {
            val topA = when {
                isPressed -> (kAlpha * 0.42f).toInt()
                isFn -> (kAlpha * 0.16f).toInt()
                else -> (kAlpha * 0.25f).toInt()
            }
            val botA = when {
                isPressed -> (kAlpha * 0.26f).toInt()
                isFn -> (kAlpha * 0.08f).toInt()
                else -> (kAlpha * 0.13f).toInt()
            }
            GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.argb(topA, 255, 255, 255), Color.argb(botA, 226, 232, 240))
            ).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(if (isPressed && prefs.softScatter) 130 else 55, 255, 255, 255))
            }
        } else {
            val colors = when {
                isPressed -> intArrayOf(
                    Color.argb(248, 224, 236, 255),
                    Color.argb(242, 206, 222, 248)
                )
                isFn -> intArrayOf(
                    Color.argb((kAlpha * 0.84f).toInt(), 219, 228, 244),
                    Color.argb((kAlpha * 0.72f).toInt(), 198, 210, 232)
                )
                else -> intArrayOf(
                    Color.argb(kAlpha, 255, 255, 255),
                    Color.argb((kAlpha * 0.88f).toInt(), 242, 246, 255)
                )
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(if (isPressed && prefs.softScatter) 245 else 190, 255, 255, 255))
            }
        }
    }

    fun popupDrawable(ctx: Context, prefs: Prefs): GradientDrawable {
        val radius = dp(ctx, 16f).toFloat()
        val colors = if (prefs.darkTheme) {
            intArrayOf(Color.argb(248, 36, 44, 62), Color.argb(244, 24, 30, 44))
        } else {
            intArrayOf(Color.argb(248, 255, 255, 255), Color.argb(244, 241, 246, 255))
        }
        return GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
            cornerRadius = radius
            setStroke(dp(ctx, 1f), if (prefs.darkTheme) Color.argb(65, 255, 255, 255) else Color.argb(230, 255, 255, 255))
        }
    }

    fun spacebarDrawable(ctx: Context, prefs: Prefs, isPressed: Boolean = false): GradientDrawable {
        val radius = dp(ctx, 11f).toFloat()
        val strokeW = dp(ctx, 1.2f).coerceAtLeast(1)
        return if (prefs.darkTheme) {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(115, 59, 130, 246), Color.argb(75, 37, 99, 235))
            } else {
                intArrayOf(Color.argb(75, 59, 130, 246), Color.argb(45, 37, 99, 235))
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(180, 96, 165, 250))
            }
        } else {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(225, 200, 222, 255), Color.argb(205, 180, 210, 252))
            } else {
                intArrayOf(Color.argb(205, 216, 232, 255), Color.argb(180, 202, 222, 252))
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.parseColor("#4F8EF7"))
            }
        }
    }

    fun textColor(prefs: Prefs): Int =
        if (prefs.darkTheme) Color.parseColor("#F8FAFC") else Color.parseColor("#0F172A")

    fun subTextColor(prefs: Prefs): Int =
        if (prefs.darkTheme) Color.parseColor("#94A3B8") else Color.parseColor("#475569")
}
