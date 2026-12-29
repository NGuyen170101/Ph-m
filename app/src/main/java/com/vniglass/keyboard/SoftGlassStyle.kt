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
                    if (isDark) Color.argb(56, 255, 255, 255) else Color.argb(150, 255, 255, 255)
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

    /**
     * Borderless floating frosted-glass key:
     * - No harsh stroke border; uses a soft bottom drop shadow for 3D elevation.
     * - Semi-translucent lighter frost fill so live background blur diffuses softly through each key.
     * - Subtle top inner light sheen for tactile HyperOS 4 glass depth.
     */
    private fun buildShadowGlassKey(
        ctx: Context,
        radius: Float,
        bodyColors: IntArray,
        shadowColor: Int,
        sheenTopAlpha: Int,
        isPressed: Boolean
    ): Drawable {
        val shadowOffset = if (isPressed) dp(ctx, 0.8f).coerceAtLeast(1) else dp(ctx, 2.2f).coerceAtLeast(2)

        val shadowLayer = GradientDrawable().apply {
            setColor(shadowColor)
            cornerRadius = radius
        }
        val bodyLayer = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, bodyColors).apply {
            cornerRadius = radius
        }
        val sheenLayer = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(
                Color.argb(sheenTopAlpha, 255, 255, 255),
                Color.argb(0, 255, 255, 255)
            )
        ).apply {
            cornerRadius = radius
        }

        return LayerDrawable(arrayOf(shadowLayer, bodyLayer, sheenLayer)).apply {
            // Shadow sits slightly below key face
            setLayerInset(0, 0, shadowOffset, 0, 0)
            // Key face & soft top sheen float above shadow (depresses smoothly on press)
            val topShift = if (isPressed) dp(ctx, 1f).coerceAtLeast(1) else 0
            setLayerInset(1, 0, topShift, 0, shadowOffset)
            setLayerInset(2, 0, topShift, 0, shadowOffset + dp(ctx, 14f))
        }
    }

    fun keyDrawable(
        ctx: Context,
        prefs: Prefs,
        isFn: Boolean = false,
        isAccent: Boolean = false,
        isPressed: Boolean = false
    ): Drawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 11f).toFloat()
        // Translucent frosted key alpha (lighter & airier than opaque cards so live blur shines softly through)
        val userScale = (prefs.keyOpacity / 100f).coerceIn(0.55f, 1.0f)

        if (isAccent) {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(235, 59, 130, 246), Color.argb(225, 29, 78, 216))
            } else {
                intArrayOf(Color.argb(225, 82, 152, 255), Color.argb(215, 37, 99, 235))
            }
            return buildShadowGlassKey(
                ctx, radius, colors,
                shadowColor = Color.argb(72, 15, 23, 42),
                sheenTopAlpha = 64,
                isPressed = isPressed
            )
        }

        return if (isDark) {
            val colors = when {
                isPressed -> intArrayOf(
                    Color.argb(215, 76, 118, 184),
                    Color.argb(200, 52, 84, 146)
                )
                isFn -> intArrayOf(
                    Color.argb((125 * userScale).toInt().coerceIn(72, 150), 42, 50, 68),
                    Color.argb((108 * userScale).toInt().coerceIn(62, 132), 30, 37, 52)
                )
                else -> intArrayOf(
                    Color.argb((168 * userScale).toInt().coerceIn(96, 195), 62, 72, 94),
                    Color.argb((148 * userScale).toInt().coerceIn(84, 175), 46, 54, 74)
                )
            }
            buildShadowGlassKey(
                ctx, radius, colors,
                shadowColor = Color.argb(if (isPressed) 55 else 115, 3, 7, 18),
                sheenTopAlpha = if (isPressed) 48 else 32,
                isPressed = isPressed
            )
        } else {
            val colors = when {
                isPressed -> intArrayOf(
                    Color.argb(230, 214, 231, 255),
                    Color.argb(218, 188, 216, 254)
                )
                isFn -> intArrayOf(
                    Color.argb((178 * userScale).toInt().coerceIn(115, 205), 226, 234, 248),
                    Color.argb((160 * userScale).toInt().coerceIn(104, 188), 212, 222, 240)
                )
                else -> intArrayOf(
                    Color.argb((216 * userScale).toInt().coerceIn(145, 235), 255, 255, 255),
                    Color.argb((198 * userScale).toInt().coerceIn(132, 220), 245, 249, 255)
                )
            }
            buildShadowGlassKey(
                ctx, radius, colors,
                shadowColor = Color.argb(if (isPressed) 26 else 48, 15, 23, 42),
                sheenTopAlpha = if (isPressed) 95 else 115,
                isPressed = isPressed
            )
        }
    }

    fun pillDrawable(ctx: Context, prefs: Prefs): Drawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 20f).toFloat()
        val colors = if (isDark) {
            intArrayOf(Color.argb(165, 62, 72, 94), Color.argb(145, 46, 54, 74))
        } else {
            intArrayOf(Color.argb(218, 255, 255, 255), Color.argb(198, 245, 249, 255))
        }
        return buildShadowGlassKey(
            ctx, radius, colors,
            shadowColor = if (isDark) Color.argb(105, 3, 7, 18) else Color.argb(42, 15, 23, 42),
            sheenTopAlpha = if (isDark) 32 else 110,
            isPressed = false
        )
    }

    fun popupDrawable(ctx: Context, prefs: Prefs): Drawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 16f).toFloat()
        val colors = if (isDark) {
            intArrayOf(Color.argb(242, 48, 58, 78), Color.argb(235, 32, 39, 55))
        } else {
            intArrayOf(Color.argb(246, 255, 255, 255), Color.argb(238, 244, 248, 255))
        }
        return buildShadowGlassKey(
            ctx, radius, colors,
            shadowColor = if (isDark) Color.argb(135, 2, 6, 16) else Color.argb(56, 15, 23, 42),
            sheenTopAlpha = if (isDark) 42 else 120,
            isPressed = false
        )
    }

    fun spacebarDrawable(ctx: Context, prefs: Prefs, isPressed: Boolean = false): Drawable {
        val isDark = prefs.isDarkActive(ctx)
        val radius = dp(ctx, 11f).toFloat()
        val userScale = (prefs.keyOpacity / 100f).coerceIn(0.55f, 1.0f)

        return if (isDark) {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(195, 59, 130, 246), Color.argb(175, 37, 99, 235))
            } else {
                intArrayOf(
                    Color.argb((165 * userScale).toInt().coerceIn(95, 190), 54, 72, 108),
                    Color.argb((145 * userScale).toInt().coerceIn(82, 170), 38, 52, 82)
                )
            }
            buildShadowGlassKey(
                ctx, radius, colors,
                shadowColor = Color.argb(if (isPressed) 55 else 115, 3, 7, 18),
                sheenTopAlpha = if (isPressed) 54 else 38,
                isPressed = isPressed
            )
        } else {
            val colors = if (isPressed) {
                intArrayOf(Color.argb(228, 200, 222, 255), Color.argb(214, 180, 210, 254))
            } else {
                intArrayOf(
                    Color.argb((212 * userScale).toInt().coerceIn(140, 230), 232, 242, 255),
                    Color.argb((194 * userScale).toInt().coerceIn(128, 214), 218, 233, 255)
                )
            }
            buildShadowGlassKey(
                ctx, radius, colors,
                shadowColor = Color.argb(if (isPressed) 26 else 48, 15, 23, 42),
                sheenTopAlpha = if (isPressed) 95 else 115,
                isPressed = isPressed
            )
        }
    }

    fun textColor(ctx: Context, prefs: Prefs): Int =
        if (prefs.isDarkActive(ctx)) Color.parseColor("#F1F5F9") else Color.parseColor("#0B1220")

    fun subTextColor(ctx: Context, prefs: Prefs): Int =
        if (prefs.isDarkActive(ctx)) Color.parseColor("#94A3B8") else Color.parseColor("#475569")
}
