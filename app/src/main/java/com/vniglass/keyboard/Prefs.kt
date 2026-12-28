package com.vniglass.keyboard

import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration

class Prefs(context: Context) {
    private val sp: SharedPreferences =
        context.getSharedPreferences("vni_glass_prefs", Context.MODE_PRIVATE)

    var blurRadius: Int
        get() = sp.getInt("blur_radius", 36)
        set(v) = sp.edit().putInt("blur_radius", v.coerceIn(0, 80)).apply()

    // Backdrop scrim opacity (72% gives a calm distraction-blocking cushion while showing smooth blur)
    var glassOpacity: Int
        get() = sp.getInt("glass_opacity", 72)
        set(v) = sp.edit().putInt("glass_opacity", v.coerceIn(30, 95)).apply()

    var keyOpacity: Int
        get() = sp.getInt("key_opacity", 88)
        set(v) = sp.edit().putInt("key_opacity", v.coerceIn(55, 100)).apply()

    var keySizePct: Int
        get() = sp.getInt("key_size_pct", 100)
        set(v) = sp.edit().putInt("key_size_pct", v.coerceIn(82, 122)).apply()

    var bottomChinDp: Int
        get() = sp.getInt("bottom_chin_dp", 46)
        set(v) = sp.edit().putInt("bottom_chin_dp", v.coerceIn(0, 80)).apply()

    // 0 = Auto (system Light/Dark), 1 = Smoked Dark Cushion, 2 = Midnight Navy Cushion, 3 = Frost Light
    var scrimPreset: Int
        get() = sp.getInt("scrim_preset", 0)
        set(v) = sp.edit().putInt("scrim_preset", v.coerceIn(0, 3)).apply()

    fun isDarkActive(context: Context): Boolean = when (scrimPreset) {
        1, 2 -> true
        3 -> false
        else -> (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
    }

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

    // true = independent motor vibration via USAGE_ALARM (background-safe on HyperOS / Android 15+)
    var hapticBypassSystem: Boolean
        get() = sp.getBoolean("haptic_bypass_system", true)
        set(v) = sp.edit().putBoolean("haptic_bypass_system", v).apply()

    // Optional native X-Axis LRA crisp hardware micro-click (PRIMITIVE_LOW_TICK)
    var hapticLraCrisp: Boolean
        get() = sp.getBoolean("haptic_lra_crisp", false)
        set(v) = sp.edit().putBoolean("haptic_lra_crisp", v).apply()

    var hapticDurationMs: Int
        get() = sp.getInt("haptic_dur_v2", 5) // 2..40ms ultra-light micro-tick
        set(v) = sp.edit().putInt("haptic_dur_v2", v.coerceIn(2, 40)).apply()

    var hapticStrength: Int
        get() = sp.getInt("haptic_amp_v2", 35) // 1..255 amplitude (whisper-light default)
        set(v) = sp.edit().putInt("haptic_amp_v2", v.coerceIn(1, 255)).apply()

    // Lock IME window to 120Hz highest display mode for buttery Xiaomi 15T responsiveness
    var highRefreshRate: Boolean
        get() = sp.getBoolean("high_refresh_rate", true)
        set(v) = sp.edit().putBoolean("high_refresh_rate", v).apply()

    // Floating Glass Overlay: app content is NOT pushed up so live content blurs directly behind keyboard
    var floatingGlassMode: Boolean
        get() = sp.getBoolean("floating_glass_mode", false)
        set(v) = sp.edit().putBoolean("floating_glass_mode", v).apply()

    // Subtle HyperOS 4 ambient soft-light sheen inside dock so blur feels rich even over solid pages
    var ambientLightMesh: Boolean
        get() = sp.getBoolean("ambient_light_mesh", true)
        set(v) = sp.edit().putBoolean("ambient_light_mesh", v).apply()

    var enterAlwaysNewline: Boolean
        get() = sp.getBoolean("enter_always_newline_v2", false)
        set(v) = sp.edit().putBoolean("enter_always_newline_v2", v).apply()

    var liveEmojiAutoSync: Boolean
        get() = sp.getBoolean("live_emoji_auto_sync", true)
        set(v) = sp.edit().putBoolean("live_emoji_auto_sync", v).apply()

    var lastEmojiSyncMs: Long
        get() = sp.getLong("last_emoji_sync_ms", 0L)
        set(v) = sp.edit().putLong("last_emoji_sync_ms", v).apply()

    fun getRecentEmojis(): List<String> {
        val raw = sp.getString("recent_emojis", "") ?: ""
        return if (raw.isBlank()) emptyList() else raw.split("|").filter { it.isNotEmpty() }
    }

    fun recordRecentEmoji(emoji: String) {
        val list = getRecentEmojis().toMutableList()
        list.remove(emoji)
        list.add(0, emoji)
        val trimmed = list.take(24)
        sp.edit().putString("recent_emojis", trimmed.joinToString("|")).apply()
    }
}
