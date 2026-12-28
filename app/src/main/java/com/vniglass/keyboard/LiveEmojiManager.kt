package com.vniglass.keyboard

import android.content.Context
import android.graphics.Paint
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

object LiveEmojiManager {
    data class EmojiGroup(val icon: String, val name: String, val emojis: List<String>)

    private const val LIVE_FEED_URL =
        "https://raw.githubusercontent.com/muan/unicode-emoji-json/main/data-by-group.json"
    private const val CACHE_FILE = "live_emoji_cache.json"
    private const val SYNC_INTERVAL_MS = 24L * 60L * 60L * 1000L

    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val glyphPaint = Paint()

    @Volatile
    private var cachedGroups: List<EmojiGroup>? = null

    private fun isSupportedByDevice(emoji: String): Boolean = try {
        glyphPaint.hasGlyph(emoji)
    } catch (_: Throwable) {
        true
    }

    private fun fallbackGroups(): List<EmojiGroup> = listOf(
        EmojiGroup(
            "😀", "Mặt cười", listOf(
                "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣",
                "😊", "😇", "🙂", "🙃", "😉", "😌", "😍", "🥰",
                "😘", "😗", "😙", "😚", "😋", "😛", "😜", "🤪",
                "🤨", "🧐", "🤓", "😎", "🤩", "🥳", "😏", "😒",
                "😔", "😟", "😕", "🙁", "😣", "😖", "😫", "😩",
                "🥺", "😢", "😭", "😤", "😠", "😡", "🤬", "🤯",
                "😳", "🥵", "🥶", "😱", "😨", "😰", "🤔", "🫡",
                "🫠", "🫢", "🫣", "🥱", "😴", "🤤", "🤐", "😶‍🌫️"
            )
        ),
        EmojiGroup(
            "👍", "Cử chỉ", listOf(
                "👋", "🤚", "🖐️", "✋", "🖖", "👌", "🤌", "🤏",
                "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆",
                "👇", "☝️", "👍", "👎", "✊", "👊", "🤛", "🤜",
                "👏", "🙌", "🫶", "👐", "🤲", "🤝", "🙏", "💪"
            )
        ),
        EmojiGroup(
            "❤️", "Cảm xúc", listOf(
                "❤️", "🩷", "🧡", "💛", "💚", "🩵", "💙", "💜",
                "🖤", "🩶", "🤍", "🤎", "💔", "❤️‍🔥", "❤️‍🩹", "❣️",
                "💕", "💞", "💓", "💗", "💖", "💘", "💝", "🔥",
                "✨", "⭐", "🌟", "💫", "⚡", "💥", "💯", "🎉"
            )
        ),
        EmojiGroup(
            "🆕", "Mới nhất", listOf(
                "🙂‍↔️", "🙂‍↕️", "🐦‍🔥", "🍋‍🟩", "🍄‍🟫", "⛓️‍💥", "🫨", "🩷",
                "🩵", "🩶", "🪭", "🪮", "🪇", "🪈", "🪼", "🪽",
                "🪻", "🫚", "🫛", "🫩", "🫆", "🫜", "🪾", "🪉",
                "🪏", "🫟", "☕", "🇻🇳", "📱", "⌨️", "🚀", "✅"
            ).filter { isSupportedByDevice(it) }
        )
    )

    fun getGroups(ctx: Context): List<EmojiGroup> {
        cachedGroups?.let { return it }
        val file = File(ctx.filesDir, CACHE_FILE)
        if (file.exists()) {
            parseFeed(file.readText())?.let { parsed ->
                if (parsed.isNotEmpty()) {
                    cachedGroups = parsed
                    return parsed
                }
            }
        }
        return fallbackGroups()
    }

    fun syncIfNeeded(ctx: Context, prefs: Prefs, force: Boolean = false, onDone: ((Boolean, Int) -> Unit)? = null) {
        if (!force && !prefs.liveEmojiAutoSync) return
        val now = System.currentTimeMillis()
        if (!force && now - prefs.lastEmojiSyncMs < SYNC_INTERVAL_MS && File(ctx.filesDir, CACHE_FILE).exists()) {
            return
        }
        executor.execute {
            try {
                val conn = (URL(LIVE_FEED_URL).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6000
                    readTimeout = 8000
                    requestMethod = "GET"
                }
                if (conn.responseCode == 200) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val parsed = parseFeed(body)
                    if (parsed != null && parsed.isNotEmpty()) {
                        File(ctx.filesDir, CACHE_FILE).writeText(body)
                        cachedGroups = parsed
                        prefs.lastEmojiSyncMs = System.currentTimeMillis()
                        val total = parsed.sumOf { it.emojis.size }
                        mainHandler.post { onDone?.invoke(true, total) }
                        return@execute
                    }
                }
                mainHandler.post { onDone?.invoke(false, 0) }
            } catch (_: Throwable) {
                mainHandler.post { onDone?.invoke(false, 0) }
            }
        }
    }

    private fun parseFeed(jsonText: String): List<EmojiGroup>? = try {
        val arr = JSONArray(jsonText)
        val iconMap = mapOf(
            "Smileys & Emotion" to "😀",
            "People & Body" to "👍",
            "Animals & Nature" to "🌿",
            "Food & Drink" to "☕",
            "Travel & Places" to "✈️",
            "Activities" to "🎉",
            "Objects" to "💡",
            "Symbols" to "❤️",
            "Flags" to "🇻🇳"
        )
        val out = mutableListOf<EmojiGroup>()
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            val name = obj.optString("name", "Emoji")
            val emojisArr = obj.optJSONArray("emojis") ?: continue
            val list = mutableListOf<String>()
            for (j in 0 until emojisArr.length()) {
                val eObj: JSONObject = emojisArr.getJSONObject(j)
                val ch = eObj.optString("emoji", "")
                if (ch.isNotEmpty() && isSupportedByDevice(ch)) {
                    list.add(ch)
                }
                if (list.size >= 80) break
            }
            if (list.isNotEmpty()) {
                out.add(EmojiGroup(iconMap[name] ?: "✨", name, list))
            }
        }
        out
    } catch (_: Throwable) {
        null
    }
}
