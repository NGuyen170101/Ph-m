package com.vniglass.keyboard

import android.content.Context
import android.content.SharedPreferences

class Prefs(context: Context) {
    private val sp: SharedPreferences =
        context.getSharedPreferences("vni_glass_prefs", Context.MODE_PRIVATE)

    var blurRadius: Int
        get() = sp.getInt("blur_radius", 28) // 28 = Subtle 120Hz iOS/HyperOS blur
        set(v) = sp.edit().putInt("blur_radius", v.coerceIn(0, 60)).apply()

    var glassOpacity: Int
        get() = sp.getInt("glass_opacity", 74)
        set(v) = sp.edit().putInt("glass_opacity", v.coerceIn(45, 95)).apply()

    var keyOpacity: Int
        get() = sp.getInt("key_opacity", 90)
        set(v) = sp.edit().putInt("key_opacity", v.coerceIn(60, 100)).apply()

    var keySizePct: Int
        get() = sp.getInt("key_size_pct", 100)
        set(v) = sp.edit().putInt("key_size_pct", v.coerceIn(82, 122)).apply()

    var darkTheme: Boolean
        get() = sp.getBoolean("dark_theme", false)
        set(v) = sp.edit().putBoolean("dark_theme", v).apply()

    var softScatter: Boolean
        get() = sp.getBoolean("soft_scatter", true)
        set(v) = sp.edit().putBoolean("soft_scatter", v).apply()

    var numberRow: Boolean
        get() = sp.getBoolean("number_row", true)
        set(v) = sp.edit().putBoolean("number_row", v).apply()

    var modernTone: Boolean
        get() = sp.getBoolean("modern_tone", true)
        set(v) = sp.edit().putBoolean("modern_tone", v).apply()

    var freeTone: Boolean
        get() = sp.getBoolean("free_tone", true)
        set(v) = sp.edit().putBoolean("free_tone", v).apply()

    var macrosEnabled: Boolean
        get() = sp.getBoolean("macros_enabled", true)
        set(v) = sp.edit().putBoolean("macros_enabled", v).apply()

    var predictionEnabled: Boolean
        get() = sp.getBoolean("prediction_enabled", true)
        set(v) = sp.edit().putBoolean("prediction_enabled", v).apply()

    var lpSlideDelayMs: Int
        get() = sp.getInt("lp_slide_delay_ms", 85)
        set(v) = sp.edit().putInt("lp_slide_delay_ms", v.coerceIn(40, 200)).apply()

    var hapticEnabled: Boolean
        get() = sp.getBoolean("haptic_enabled", true)
        set(v) = sp.edit().putBoolean("haptic_enabled", v).apply()

    var bottomChinDp: Int
        get() = sp.getInt("bottom_chin_dp", 46) // Lifts keyboard cleanly above gesture bar like Laban Key
        set(v) = sp.edit().putInt("bottom_chin_dp", v.coerceIn(0, 80)).apply()
}
