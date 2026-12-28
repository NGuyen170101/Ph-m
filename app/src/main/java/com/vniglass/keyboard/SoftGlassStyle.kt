package com.vniglass.keyboard

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.util.TypedValue

object SoftGlassStyle {
    fun dp(ctx: Context, v: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.resources.displayMetrics).toInt()

    fun dockBackground(ctx: Context, prefs: Prefs): Drawable {
        val isDark = prefs.isDarkActive(ctx)
        val alpha = (prefs.glassOpacity * 255 / 100).coerceIn(76, 242)
        val corner = if (prefs.floatingGlassMode) dp(ctx, 22f).toFloat() else 0f
        val baseColor = when {
            prefs.scrimPreset == 2 -> Color.argb(alpha, 13, 21, 40)   // Midnight Navy Cushion
            isDark -> Color.argb(alpha, 16, 20, 30)                   // Smoked Obsidian Dark Cushion
            else -> Color.argb(alpha, 244, 247, 252)                  // Frost White Light Cushion
        }
        val base = GradientDrawable().apply {
            setColor(baseColor)
            cornerRadius = corner
            if (prefs.floatingGlassMode) {
                setStroke(
                    dp(ctx, 1f).coerceAtLeast(1),
                    if (isDark) Color.argb(72, 255, 255, 255) else Color.argb(180, 255, 255, 255)
                )
            }
        }
        if (!prefs.ambientLightMesh) return base

        val sheenColors = if (isDark) {
            intArrayOf(
                Color.argb(34, 56, 189, 248),
                Color.argb(14, 167, 139, 250),
                Color.argb(0, 15, 23, 42)
            )
        } else {
            intArrayOf(
                Color.argb(46, 186, 230, 253),
                Color.argb(26, 221, 214, 254),
                Color.argb(0, 255, 255, 255)
            )
        }
        val sheen = GradientDrawable(GradientDrawable.Orientation.TL_BR, sheenColors).apply {
            cornerRadius = corner
        }
        return LayerDrawable(arrayOf(base, sheen))
    }

    fun prismaticTopRim(ctx: Context, prefs: Prefs): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val colors = if (isDark) {
            intArrayOf(
                Color.argb(25, 255, 255, 255),
                Color.argb(140, 56, 189, 248),
                Color.argb(190, 255, 255, 255),
                Color.argb(135, 167, 139, 250),
                Color.argb(25, 255, 255, 255)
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
                setStroke(strokeW, Color.argb(120, 255, 255, 255))
            }
        }

        return if (isDark) {
            // Harmonized Smoked Obsidian Glass keys: blend naturally into dark blur with crisp specular rim
            val colors = when {
                isPressed -> intArrayOf(
                    Color.argb(235, 72, 108, 168),
                    Color.argb(225, 48, 76, 132)
                )
                isFn -> intArrayOf(
                    Color.argb((kAlpha * 0.72f).toInt(), 30, 36, 50),
                    Color.argb((kAlpha * 0.65f).toInt(), 22, 27, 39)
                )
                else -> intArrayOf(
                    Color.argb((kAlpha * 0.88f).toInt().coerceAtLeast(165), 44, 52, 70),
                    Color.argb((kAlpha * 0.82f).toInt().coerceAtLeast(150), 32, 39, 54)
                )
            }
            val rimAlpha = when {
                isPressed && prefs.softScatter -> 180
                isFn -> 36
                else -> 58
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(rimAlpha, 255, 255, 255))
            }
        } else {
            val colors = when {
                isPressed -> intArrayOf(
                    Color.argb(252, 219, 234, 254),
                    Color.argb(246, 191, 219, 254)
                )
                isFn -> intArrayOf(
                    Color.argb((kAlpha * 0.90f).toInt().coerceAtMost(255), 229, 236, 248),
                    Color.argb((kAlpha * 0.84f).toInt().coerceAtMost(255), 216, 226, 242)
                )
                else -> intArrayOf(
                    Color.argb(kAlpha.coerceAtLeast(235), 255, 255, 255),
                    Color.argb((kAlpha * 0.96f).toInt().coerceAtLeast(226), 249, 251, 255)
                )
            }
            val strokeColor = if (isPressed && prefs.softScatter) {
                Color.argb(185, 59, 130, 246)
            } else {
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
            intArrayOf(Color.argb(252, 42, 50, 68), Color.argb(248, 28, 34, 48))
        } else {
            intArrayOf(Color.argb(254, 255, 255, 255), Color.argb(250, 244, 248, 255))
        }
        return GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
            cornerRadius = radius
            setStroke(
                dp(ctx, 1f).coerceAtLeast(1),
                if (isDark) Color.argb(85, 255, 255, 255) else Color.argb(45, 15, 23, 42)
            )
        }
    }

    fun spacebarDrawable(ctx: Context, prefs: Prefs, isPressed: Boolean = false): GradientDrawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 11f).toFloat()
        val strokeW = dp(ctx, 1.2f).coerceAtLeast(1)
        return if (isDark) {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(150, 59, 130, 246), Color.argb(105, 37, 99, 235))
            } else {
                intArrayOf(Color.argb(190, 38, 52, 82), Color.argb(175, 28, 40, 66))
            }
            GradientDrawable(GradientDrawable.Orientation.TL_BR, colors).apply {
                cornerRadius = radius
                setStroke(strokeW, Color.argb(185, 96, 165, 250))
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
        if (prefs.isDarkActive(ctx)) Color.parseColor("#F1F5F9") else Color.parseColor("#0B1220")

    fun subTextColor(ctx: Context, prefs: Prefs): Int =
        if (prefs.isDarkActive(ctx)) Color.parseColor("#94A3B8") else Color.parseColor("#475569")
}
