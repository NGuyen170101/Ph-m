package com.vniglass.keyboard

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.inputmethodservice.InputMethodService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.text.InputType
import android.widget.HorizontalScrollView
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.ImageView
import android.content.res.ColorStateList
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

class VniGlassImeService : InputMethodService() {

    private lateinit var prefs: Prefs
    private val mainHandler = Handler(Looper.getMainLooper())

    private var isVietnamese = true
    private var layoutMode = LayoutMode.ALPHA
    private var shiftState = 0 // 0=lower, 1=shift, 2=caps
    private var lastShiftTap = 0L
    private var textEditMode = false
    private var selectingText = false
    private var activeSubPanel: String? = null // "emoji" | "clip" | null

    private lateinit var rootDock: LinearLayout
    private lateinit var topRimView: View
    private lateinit var toolbarIconsRow: LinearLayout
    private lateinit var suggestionWrap: LinearLayout
    private lateinit var suggestionStrip: LinearLayout
    private lateinit var subPanelContainer: LinearLayout
    private lateinit var textEditContainer: LinearLayout
    private lateinit var keyboardRowsContainer: LinearLayout
    private val toolbarIconViews = mutableListOf<ImageView>()
    private var micPillView: FrameLayout? = null
    private var navBottomInsetPx: Int = 0
    private var cachedVibrator: Vibrator? = null
    private var activePendingCommit: (() -> Unit)? = null
    private val letterKeyViews = mutableListOf<Pair<String, TextView>>()
    private var shiftIconView: ImageView? = null
    private var sugDebounceRunnable: Runnable? = null
    private var cachedNormalKeyBg: android.graphics.drawable.Drawable? = null
    private var cachedPressedKeyBg: android.graphics.drawable.Drawable? = null

    private var previewPopup: PopupWindow? = null
    private var previewTextView: TextView? = null
    private var lpPopup: PopupWindow? = null
    private val lpCells = mutableListOf<TextView>()
    private var lpSelectedIdx = 0
    private var lpPendingIdx = -1
    private var lpHoverRunnable: Runnable? = null

    private enum class LayoutMode { ALPHA, SYM1, SYM2 }

    private val vniNumHints = mapOf(
        "1" to "´", "2" to "`", "3" to "?", "4" to "~", "5" to "•",
        "6" to "^", "7" to "'", "8" to "˘", "9" to "đ", "0" to ""
    )

    private val alphaRows = listOf(
        listOf("q", "w", "e", "r", "t", "y", "u", "i", "o", "p"),
        listOf("a", "s", "d", "f", "g", "h", "j", "k", "l"),
        listOf("SHIFT", "z", "x", "c", "v", "b", "n", "m", "BACKSPACE")
    )

    private val sym1Rows = listOf(
        listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "0"),
        listOf("@", "#", "$", "_", "&", "-", "+", "(", ")", "/"),
        listOf("SYM2", "*", "\"", "'", ":", ";", "!", "?", "BACKSPACE")
    )

    private val sym2Rows = listOf(
        listOf("~", "`", "|", "•", "√", "π", "÷", "×", "¶", "Δ"),
        listOf("£", "¢", "€", "¥", "^", "°", "=", "{", "}", "\\"),
        listOf("SYM1", "%", "©", "®", "™", "✓", "[", "]", "BACKSPACE")
    )

    private val longPressMap: Map<String, List<String>> = mapOf(
        "a" to listOf("à", "á", "ả", "ã", "ạ", "ă", "ằ", "ắ", "ẳ", "ẵ", "ặ", "â", "ầ", "ấ", "ẩ", "ẫ", "ậ"),
        "e" to listOf("è", "é", "ẻ", "ẽ", "ẹ", "ê", "ề", "ế", "ể", "ễ", "ệ"),
        "i" to listOf("ì", "í", "ỉ", "ĩ", "ị"),
        "o" to listOf("ò", "ó", "ỏ", "õ", "ọ", "ô", "ồ", "ố", "ổ", "ỗ", "ộ", "ơ", "ờ", "ớ", "ở", "ỡ", "ợ"),
        "u" to listOf("ù", "ú", "ủ", "ũ", "ụ", "ư", "ừ", "ứ", "ử", "ữ", "ự"),
        "y" to listOf("ỳ", "ý", "ỷ", "ỹ", "ỵ"),
        "d" to listOf("đ"),
        "1" to listOf("¹", "½", "⅓", "¼"),
        "2" to listOf("²", "⅔"),
        "3" to listOf("³", "¾"),
        "4" to listOf("⁴"),
        "5" to listOf("⁵"),
        "6" to listOf("⁶"),
        "7" to listOf("⁷"),
        "8" to listOf("⁸"),
        "9" to listOf("⁹"),
        "0" to listOf("°", "⁰", "∅"),
        "(" to listOf("<", "{", "["),
        ")" to listOf(">", "}", "]"),
        "-" to listOf("_", "–", "—", "±"),
        "+" to listOf("±", "×", "÷", "="),
        "=" to listOf("≠", "≈", "≤", "≥", "∞"),
        "$" to listOf("₫", "€", "£", "¥", "¢"),
        "%" to listOf("‰", "°"),
        "!" to listOf("¡", "!?", "‼"),
        "?" to listOf("¿", "?!"),
        "." to listOf(",", "?", "!", "…", ":", ";", "@", ".vn", ".com"),
        "," to listOf(";", ":", "_", "-")
    )

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        cachedVibrator = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
        } catch (_: Throwable) { null }
        LiveEmojiManager.syncIfNeeded(this, prefs)
    }

    override fun onCreateInputView(): View {
        rootDock = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setPadding(0, 0, 0, SoftGlassStyle.dp(context, prefs.bottomChinDp.toFloat()))
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootDock) { v, insets ->
            navBottomInsetPx = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
            val chinPx = SoftGlassStyle.dp(this, prefs.bottomChinDp.toFloat())
            v.setPadding(0, 0, 0, maxOf(chinPx, navBottomInsetPx + SoftGlassStyle.dp(this, 10f)))
            insets
        }

        topRimView = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                SoftGlassStyle.dp(context, 2f)
            )
        }
        rootDock.addView(topRimView)

        val topBar = buildToolbar()
        rootDock.addView(topBar)

        subPanelContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(
                SoftGlassStyle.dp(context, 8f),
                0,
                SoftGlassStyle.dp(context, 8f),
                SoftGlassStyle.dp(context, 6f)
            )
        }
        rootDock.addView(subPanelContainer)

        textEditContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(
                SoftGlassStyle.dp(context, 10f),
                SoftGlassStyle.dp(context, 4f),
                SoftGlassStyle.dp(context, 10f),
                SoftGlassStyle.dp(context, 6f)
            )
        }
        rootDock.addView(textEditContainer)

        keyboardRowsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(
                SoftGlassStyle.dp(context, 5f),
                0,
                SoftGlassStyle.dp(context, 5f),
                0
            )
        }
        rootDock.addView(keyboardRowsContainer)

        applyWindowBlurAndTheme()
        rebuildKeyboardRows()
        return rootDock
    }

    override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
        super.onStartInputView(info, restarting)
        applyWindowBlurAndTheme()
        rebuildKeyboardRows()
        updateSuggestions()
    }

    private fun applyWindowBlurAndTheme() {
        rootDock.background = SoftGlassStyle.dockBackground(prefs)
        val chinPx = SoftGlassStyle.dp(this, prefs.bottomChinDp.toFloat())
        rootDock.setPadding(0, 0, 0, maxOf(chinPx, navBottomInsetPx + SoftGlassStyle.dp(this, 10f)))
        topRimView.visibility = if (prefs.softScatter) View.VISIBLE else View.GONE
        topRimView.background = SoftGlassStyle.prismaticTopRim(prefs)
        val iconTint = ColorStateList.valueOf(SoftGlassStyle.textColor(prefs))
        toolbarIconViews.forEach { it.imageTintList = iconTint }
        micPillView?.background = SoftGlassStyle.keyDrawable(this, prefs).apply {
            cornerRadius = SoftGlassStyle.dp(this@VniGlassImeService, 20f).toFloat()
        }

        window?.window?.let { w ->
            w.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val radius = prefs.blurRadius
                if (radius > 0) {
                    w.addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
                    w.setBackgroundBlurRadius(radius)
                } else {
                    w.clearFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
                    w.setBackgroundBlurRadius(0)
                }
            }
        }
    }

    // ---------------------------------------------------------
    // Monochrome Toolbar (Mic/Haptic, Theme, Settings, Clip, <I>, Emoji right)
    // ---------------------------------------------------------
    private fun buildToolbar(): LinearLayout {
        toolbarIconViews.clear()
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(
                SoftGlassStyle.dp(context, 10f),
                SoftGlassStyle.dp(context, 6f),
                SoftGlassStyle.dp(context, 10f),
                SoftGlassStyle.dp(context, 6f)
            )
            minimumHeight = SoftGlassStyle.dp(context, 48f)
        }

        toolbarIconsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val tint = ColorStateList.valueOf(SoftGlassStyle.textColor(prefs))

        // Left circular Mic pill (exact match to 6505.jpg & 2e764262.jpeg)
        val pillSize = SoftGlassStyle.dp(this, 38f)
        val micContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(pillSize, pillSize).apply {
                marginEnd = SoftGlassStyle.dp(context, 6f)
            }
            background = SoftGlassStyle.keyDrawable(context, prefs).apply {
                cornerRadius = (pillSize / 2f)
            }
            setOnClickListener {
                performHaptic(this)
                prefs.hapticEnabled = !prefs.hapticEnabled
            }
        }
        val micImg = ImageView(this).apply {
            setImageResource(R.drawable.ic_tb_mic)
            imageTintList = tint
            val s = SoftGlassStyle.dp(context, 20f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        toolbarIconViews.add(micImg)
        micContainer.addView(micImg)
        micPillView = micContainer
        toolbarIconsRow.addView(micContainer)

        fun makeVectorBtn(resId: Int, onClick: () -> Unit): FrameLayout {
            val wrap = FrameLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams(0, SoftGlassStyle.dp(context, 38f), 1f)
                setOnClickListener {
                    performHaptic(this)
                    animateLiveIcon(this, rotate = (resId == R.drawable.ic_tb_settings))
                    onClick()
                }
            }
            val iv = ImageView(this).apply {
                setImageResource(resId)
                imageTintList = tint
                val s = SoftGlassStyle.dp(context, 21f)
                layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
            }
            toolbarIconViews.add(iv)
            wrap.addView(iv)
            return wrap
        }

        toolbarIconsRow.addView(makeVectorBtn(R.drawable.ic_tb_theme) {
            prefs.darkTheme = !prefs.darkTheme
            applyWindowBlurAndTheme()
            rebuildKeyboardRows()
            if (textEditMode) buildTextEditPanel()
        })
        toolbarIconsRow.addView(makeVectorBtn(R.drawable.ic_tb_settings) {
            val intent = Intent(this, SettingsActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        })
        toolbarIconsRow.addView(makeVectorBtn(R.drawable.ic_tb_clipboard) {
            toggleSubPanel("clip")
        })
        toolbarIconsRow.addView(makeVectorBtn(R.drawable.ic_tb_textedit) {
            setTextEditMode(!textEditMode)
        })

        suggestionWrap = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val backBtn = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                SoftGlassStyle.dp(context, 38f),
                SoftGlassStyle.dp(context, 38f)
            )
            setOnClickListener {
                performHaptic(this)
                animateLiveIcon(this)
                toolbarIconsRow.visibility = View.VISIBLE
                suggestionWrap.visibility = View.GONE
            }
        }
        val menuIv = ImageView(this).apply {
            setImageResource(R.drawable.ic_tb_menu)
            imageTintList = tint
            val s = SoftGlassStyle.dp(context, 21f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        toolbarIconViews.add(menuIv)
        backBtn.addView(menuIv)
        suggestionStrip = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        suggestionWrap.addView(backBtn)
        suggestionWrap.addView(suggestionStrip)

        // Far right: Monochrome outline Emoji icon
        val emojiWrap = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(SoftGlassStyle.dp(context, 40f), SoftGlassStyle.dp(context, 38f))
            setOnClickListener {
                performHaptic(this)
                toggleSubPanel("emoji")
            }
        }
        val emojiImg = ImageView(this).apply {
            setImageResource(R.drawable.ic_tb_emoji)
            imageTintList = tint
            val s = SoftGlassStyle.dp(context, 22f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        toolbarIconViews.add(emojiImg)
        emojiWrap.addView(emojiImg)

        bar.addView(toolbarIconsRow)
        bar.addView(suggestionWrap)
        bar.addView(emojiWrap)
        return bar
    }

    private fun toggleSubPanel(panel: String?) {
        activeSubPanel = if (activeSubPanel == panel) null else panel
        subPanelContainer.removeAllViews()
        if (activeSubPanel == null) {
            subPanelContainer.visibility = View.GONE
            return
        }
        setTextEditMode(false)
        subPanelContainer.visibility = View.VISIBLE
        when (activeSubPanel) {
            "emoji" -> {
                LiveEmojiManager.syncIfNeeded(this, prefs)
                val groups = LiveEmojiManager.getGroups(this)
                val recent = prefs.getRecentEmojis()
                val allTabs = buildList {
                    if (recent.isNotEmpty()) add(LiveEmojiManager.EmojiGroup("🕒", "Gần đây", recent))
                    addAll(groups)
                }
                var selectedTab = 0

                val tabScroll = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false }
                val tabRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                tabScroll.addView(tabRow)
                subPanelContainer.addView(tabScroll)

                val gridScroll = ScrollView(this).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        SoftGlassStyle.dp(context, 165f)
                    )
                }
                val grid = GridLayout(this).apply { columnCount = 8 }
                gridScroll.addView(grid)
                subPanelContainer.addView(gridScroll)

                fun renderEmojiGroup(tabIdx: Int) {
                    selectedTab = tabIdx
                    grid.removeAllViews()
                    val list = allTabs.getOrNull(tabIdx)?.emojis.orEmpty()
                    list.forEach { em ->
                        val tv = TextView(this).apply {
                            text = em
                            gravity = Gravity.CENTER
                            setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
                            setPadding(0, SoftGlassStyle.dp(context, 6f), 0, SoftGlassStyle.dp(context, 6f))
                            layoutParams = GridLayout.LayoutParams().apply {
                                width = 0
                                columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                            }
                            setOnClickListener {
                                performHaptic(this)
                                prefs.recordRecentEmoji(em)
                                currentInputConnection?.commitText(em, 1)
                            }
                        }
                        grid.addView(tv)
                    }
                    for (i in 0 until tabRow.childCount) {
                        val child = tabRow.getChildAt(i)
                        child.alpha = if (i == selectedTab) 1f else 0.5f
                    }
                }

                allTabs.forEachIndexed { idx, grp ->
                    val tb = TextView(this).apply {
                        text = grp.icon
                        gravity = Gravity.CENTER
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
                        val pH = SoftGlassStyle.dp(context, 10f)
                        val pV = SoftGlassStyle.dp(context, 4f)
                        setPadding(pH, pV, pH, pV)
                        setOnClickListener {
                            performHaptic(this)
                            renderEmojiGroup(idx)
                        }
                    }
                    tabRow.addView(tb)
                }
                renderEmojiGroup(0)
            }
            "clip" -> {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clipText = cm.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty()
                val tv = TextView(this).apply {
                    text = if (clipText.isNotEmpty()) "Dán: $clipText" else "Clipboard đang trống"
                    setTextColor(SoftGlassStyle.textColor(prefs))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    background = SoftGlassStyle.keyDrawable(context, prefs)
                    setPadding(
                        SoftGlassStyle.dp(context, 12f),
                        SoftGlassStyle.dp(context, 10f),
                        SoftGlassStyle.dp(context, 12f),
                        SoftGlassStyle.dp(context, 10f)
                    )
                    setOnClickListener {
                        if (clipText.isNotEmpty()) {
                            performHaptic(this)
                            currentInputConnection?.commitText(clipText, 1)
                            toggleSubPanel(null)
                        }
                    }
                }
                subPanelContainer.addView(tv)
            }
        }
    }

    // ---------------------------------------------------------
    // "Chọn văn bản" (Text Selection & Editing Panel)
    // ---------------------------------------------------------
    private fun setTextEditMode(enabled: Boolean) {
        textEditMode = enabled
        if (enabled) {
            activeSubPanel = null
            subPanelContainer.visibility = View.GONE
            buildTextEditPanel()
        } else {
            selectingText = false
        }
        textEditContainer.visibility = if (enabled) View.VISIBLE else View.GONE
        keyboardRowsContainer.visibility = if (enabled) View.GONE else View.VISIBLE
    }

    private fun buildTextEditPanel() {
        textEditContainer.removeAllViews()
        val header = TextView(this).apply {
            text = "←  Chọn văn bản"
            setTextColor(SoftGlassStyle.textColor(prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
            setPadding(0, 0, 0, SoftGlassStyle.dp(context, 8f))
            setOnClickListener { setTextEditMode(false) }
        }
        textEditContainer.addView(header)

        val split = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                SoftGlassStyle.dp(context, 200f)
            )
        }

        // Left: D-Pad + Chọn + Home/End
        val left = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
        }

        fun navBtn(sym: String, onClick: () -> Unit): TextView = TextView(this).apply {
            text = sym
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            val s = SoftGlassStyle.dp(context, 42f)
            layoutParams = LinearLayout.LayoutParams(s, s)
            setOnClickListener {
                performHaptic(this)
                onClick()
            }
        }

        fun sendNavKey(keyCode: Int) {
            val ic = currentInputConnection ?: return
            val meta = if (selectingText) KeyEvent.META_SHIFT_ON else 0
            ic.sendKeyEvent(KeyEvent(0, 0, KeyEvent.ACTION_DOWN, keyCode, 0, meta))
            ic.sendKeyEvent(KeyEvent(0, 0, KeyEvent.ACTION_UP, keyCode, 0, meta))
        }

        left.addView(navBtn("▲") { sendNavKey(KeyEvent.KEYCODE_DPAD_UP) })
        val midRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        midRow.addView(navBtn("◄") { sendNavKey(KeyEvent.KEYCODE_DPAD_LEFT) })
        val selBtn = TextView(this).apply {
            text = "Chọn"
            gravity = Gravity.CENTER
            setTextColor(if (selectingText) Color.WHITE else SoftGlassStyle.textColor(prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            background = SoftGlassStyle.keyDrawable(context, prefs, isAccent = selectingText)
            setPadding(SoftGlassStyle.dp(context, 14f), 0, SoftGlassStyle.dp(context, 14f), 0)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                SoftGlassStyle.dp(context, 42f)
            )
            setOnClickListener {
                performHaptic(this)
                selectingText = !selectingText
                background = SoftGlassStyle.keyDrawable(context, prefs, isAccent = selectingText)
                setTextColor(if (selectingText) Color.WHITE else SoftGlassStyle.textColor(prefs))
            }
        }
        midRow.addView(selBtn)
        midRow.addView(navBtn("►") { sendNavKey(KeyEvent.KEYCODE_DPAD_RIGHT) })
        left.addView(midRow)
        left.addView(navBtn("▼") { sendNavKey(KeyEvent.KEYCODE_DPAD_DOWN) })

        val homeEndRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        homeEndRow.addView(navBtn("|◄") { sendNavKey(KeyEvent.KEYCODE_MOVE_HOME) })
        homeEndRow.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(SoftGlassStyle.dp(context, 28f), 1)
        })
        homeEndRow.addView(navBtn("►|") { sendNavKey(KeyEvent.KEYCODE_MOVE_END) })
        left.addView(homeEndRow)

        // Right: 2x3 action grid
        val right = GridLayout(this).apply {
            columnCount = 2
            rowCount = 3
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
        }

        val actions = listOf(
            "Tất cả" to { currentInputConnection?.performContextMenuAction(android.R.id.selectAll) },
            "⌫" to { currentInputConnection?.deleteSurroundingText(1, 0) },
            "Sao chép" to { currentInputConnection?.performContextMenuAction(android.R.id.copy) },
            "Cắt" to { currentInputConnection?.performContextMenuAction(android.R.id.cut) },
            "Dán" to { currentInputConnection?.performContextMenuAction(android.R.id.paste) },
            "↵" to { sendEnterKey() }
        )

        actions.forEach { (label, action) ->
            val btn = TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                setTextColor(SoftGlassStyle.textColor(prefs))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                background = SoftGlassStyle.keyDrawable(context, prefs)
                layoutParams = GridLayout.LayoutParams().apply {
                    width = 0
                    height = 0
                    columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                    rowSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                    val m = SoftGlassStyle.dp(context, 4f)
                    setMargins(m, m, m, m)
                }
                setOnClickListener {
                    performHaptic(this)
                    action()
                }
            }
            right.addView(btn)
        }

        split.addView(left)
        split.addView(right)
        textEditContainer.addView(split)
    }

    // ---------------------------------------------------------
    // Keyboard Rows + Soft Glass Keys + Preview + Long-Press
    // ---------------------------------------------------------
    private fun refreshKeyCaseInPlace() {
        val isUpper = layoutMode == LayoutMode.ALPHA && shiftState > 0
        letterKeyViews.forEach { (raw, tv) ->
            tv.text = if (isUpper) raw.uppercase() else raw
        }
        shiftIconView?.apply {
            setImageResource(if (shiftState > 0) R.drawable.ic_key_shift_on else R.drawable.ic_key_shift)
            imageTintList = ColorStateList.valueOf(
                if (shiftState == 2) Color.parseColor("#2563EB") else SoftGlassStyle.textColor(prefs)
            )
        }
    }

    private fun rebuildKeyboardRows() {
        letterKeyViews.clear()
        cachedNormalKeyBg = SoftGlassStyle.keyDrawable(this, prefs, isPressed = false)
        cachedPressedKeyBg = SoftGlassStyle.keyDrawable(this, prefs, isPressed = true)
        keyboardRowsContainer.removeAllViews()
        val scale = prefs.keySizePct / 100f
        val keyH = SoftGlassStyle.dp(this, 48f * scale)
        val numH = SoftGlassStyle.dp(this, 41f * scale)
        val gap = SoftGlassStyle.dp(this, (4.5f * scale).coerceAtLeast(3f))
        val rowGap = SoftGlassStyle.dp(this, (8f * scale).coerceAtLeast(5f))

        if (prefs.numberRow && layoutMode == LayoutMode.ALPHA) {
            val row = makeRow(rowGap)
            (1..10).forEach { i ->
                val n = if (i == 10) "0" else i.toString()
                val hint = if (isVietnamese) vniNumHints[n].orEmpty() else ""
                val keyView = buildCharKey(n, n, numH, gap, isNum = true, microHint = hint)
                row.addView(keyView)
            }
            keyboardRowsContainer.addView(row)
        }

        val rows = when (layoutMode) {
            LayoutMode.ALPHA -> alphaRows
            LayoutMode.SYM1 -> sym1Rows
            LayoutMode.SYM2 -> sym2Rows
        }

        rows.forEachIndexed { idx, keys ->
            val row = makeRow(rowGap)
            if (idx == 1 && layoutMode == LayoutMode.ALPHA) {
                val pad = SoftGlassStyle.dp(this, 14f)
                row.setPadding(pad, 0, pad, 0)
            }
            keys.forEach { k ->
                when (k) {
                    "SHIFT" -> row.addView(buildShiftKey(keyH, gap))
                    "BACKSPACE" -> row.addView(buildBackspaceKey(keyH, gap))
                    "SYM1", "SYM2" -> row.addView(buildFnKey(if (k == "SYM2") "=\\<" else "?123", 1.45f, keyH, gap) {
                        layoutMode = if (k == "SYM2") LayoutMode.SYM2 else LayoutMode.SYM1
                        rebuildKeyboardRows()
                    })
                    else -> {
                        val isUpper = layoutMode == LayoutMode.ALPHA && shiftState > 0
                        val display = if (isUpper) k.uppercase() else k
                        row.addView(buildCharKey(k, display, keyH, gap))
                    }
                }
            }
            keyboardRowsContainer.addView(row)
        }

        // Bottom Row (Exact Laban Key 6517.jpg layout): ?123 | Globe+, | Spacebar | . | Live Action Enter
        val bottom = makeRow(0)
        bottom.addView(buildFlatFnKey(if (layoutMode == LayoutMode.ALPHA) "?123" else "ABC", 1.35f, keyH, gap) {
            layoutMode = if (layoutMode == LayoutMode.ALPHA) LayoutMode.SYM1 else LayoutMode.ALPHA
            rebuildKeyboardRows()
        })
        bottom.addView(buildGlobeCommaKey(keyH, gap))
        bottom.addView(buildSpaceKey(keyH, gap))
        bottom.addView(buildFlatCharKey(".", ".", keyH, gap, weight = 1.05f))
        bottom.addView(buildLiveEnterKey(keyH, gap))
        keyboardRowsContainer.addView(bottom)
    }

    private fun makeRow(bottomMargin: Int): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { setMargins(0, 0, 0, bottomMargin) }
    }

    private fun buildCharKey(
        rawKey: String,
        display: String,
        heightPx: Int,
        gapPx: Int,
        weight: Float = 1f,
        isNum: Boolean = false,
        microHint: String = ""
    ): FrameLayout {
        val box = FrameLayout(this).apply {
            background = SoftGlassStyle.keyDrawable(context, prefs)
            layoutParams = LinearLayout.LayoutParams(0, heightPx, weight).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }

        val scale = (prefs.keySizePct / 100f).coerceIn(0.86f, 1.16f)
        val tv = TextView(this).apply {
            text = display
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, (if (isNum) 14f else 18f) * scale)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        if (layoutMode == LayoutMode.ALPHA && rawKey.length == 1 && rawKey[0].isLetter()) {
            letterKeyViews.add(rawKey to tv)
        }
        box.addView(tv)

        if (microHint.isNotEmpty()) {
            val hintTv = TextView(this).apply {
                text = microHint
                setTextColor(SoftGlassStyle.subTextColor(prefs))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f)
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.TOP or Gravity.END
                ).apply {
                    setMargins(0, SoftGlassStyle.dp(context, 2f), SoftGlassStyle.dp(context, 4f), 0)
                }
            }
            box.addView(hintTv)
        }

        val hasLongPress = longPressMap.containsKey(rawKey.lowercase())
        var lpTriggered = false
        var committedOnDown = false
        var openRawX = 0f
        var openRawY = 0f
        var passedDeadzone = false
        var lpRunnable: Runnable? = null

        val isFlatKey = (rawKey == ".")
        var myPendingFlush: (() -> Unit)? = null

        box.setOnTouchListener { v, ev ->
            val currentChar = tv.text.toString()
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    // Two-thumb fast rollover: immediately flush any previous pending key in exact order!
                    activePendingCommit?.invoke()
                    activePendingCommit = null

                    lpTriggered = false
                    committedOnDown = false
                    passedDeadzone = false
                    openRawX = ev.rawX
                    openRawY = ev.rawY
                    if (!isFlatKey) {
                        v.background = cachedPressedKeyBg?.constantState?.newDrawable()?.mutate()
                            ?: SoftGlassStyle.keyDrawable(this, prefs, isPressed = true)
                    }
                    performHaptic(v)
                    showKeyPreview(v, currentChar)

                    if (!hasLongPress) {
                        committedOnDown = true
                        commitTypedChar(currentChar)
                    } else {
                        val capturedChar = currentChar
                        myPendingFlush = {
                            if (!committedOnDown && !lpTriggered) {
                                lpRunnable?.let { mainHandler.removeCallbacks(it) }
                                committedOnDown = true
                                commitTypedChar(capturedChar)
                            }
                        }
                        activePendingCommit = myPendingFlush
                        lpRunnable = Runnable {
                            if (activePendingCommit === myPendingFlush) activePendingCommit = null
                            lpTriggered = true
                            hideKeyPreview()
                            openLongPressGrid(v, rawKey, capturedChar != rawKey.lowercase())
                        }
                        mainHandler.postDelayed(lpRunnable!!, 250L)
                    }
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    if (lpTriggered) {
                        if (!passedDeadzone) {
                            val dz = SoftGlassStyle.dp(this, 16f).toFloat()
                            if (hypot(ev.rawX - openRawX, ev.rawY - openRawY) >= dz) {
                                passedDeadzone = true
                            }
                        }
                        if (passedDeadzone) {
                            updateLongPressHover(ev.rawX, ev.rawY)
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    lpRunnable?.let { mainHandler.removeCallbacks(it) }
                    if (activePendingCommit === myPendingFlush) activePendingCommit = null
                    if (!isFlatKey) {
                        v.background = cachedNormalKeyBg?.constantState?.newDrawable()?.mutate()
                            ?: SoftGlassStyle.keyDrawable(this, prefs, isPressed = false)
                    }
                    hideKeyPreview()
                    if (lpTriggered) {
                        val chosen = lpCells.getOrNull(lpSelectedIdx)?.text?.toString()
                        closeLongPressGrid()
                        if (!chosen.isNullOrEmpty()) {
                            currentInputConnection?.commitText(chosen, 1)
                            if (shiftState == 1 && chosen.length == 1 && chosen[0].isUpperCase()) {
                                shiftState = 0
                                refreshKeyCaseInPlace()
                            }
                            scheduleSuggestionsUpdate()
                        }
                    } else if (!committedOnDown && ev.actionMasked == MotionEvent.ACTION_UP) {
                        committedOnDown = true
                        commitTypedChar(currentChar)
                    }
                    true
                }
                else -> false
            }
        }
        return box
    }

    private fun buildShiftKey(heightPx: Int, gapPx: Int): FrameLayout {
        val active = shiftState > 0
        val box = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.45f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
            setOnClickListener {
                performHaptic(this)
                animateLiveIcon(this)
                val now = System.currentTimeMillis()
                shiftState = if (now - lastShiftTap < 320L) {
                    if (shiftState == 2) 0 else 2
                } else {
                    if (shiftState == 0) 1 else 0
                }
                lastShiftTap = now
                refreshKeyCaseInPlace()
            }
        }
        val iv = ImageView(this).apply {
            setImageResource(if (active) R.drawable.ic_key_shift_on else R.drawable.ic_key_shift)
            imageTintList = ColorStateList.valueOf(
                if (shiftState == 2) Color.parseColor("#2563EB") else SoftGlassStyle.textColor(prefs)
            )
            val s = SoftGlassStyle.dp(context, 23f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        shiftIconView = iv
        box.addView(iv)
        return box
    }

    private fun buildBackspaceKey(heightPx: Int, gapPx: Int): FrameLayout {
        return FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.45f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
            val iv = ImageView(context).apply {
                setImageResource(R.drawable.ic_key_backspace)
                imageTintList = ColorStateList.valueOf(SoftGlassStyle.textColor(prefs))
                val s = SoftGlassStyle.dp(context, 24f)
                layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
            }
            addView(iv)

            var startX = 0f
            var swiped = false
            var repeating = false
            var repeatCount = 0
            var holdRunnable: Runnable? = null
            var repeatRunnable: Runnable? = null

            fun stopAll() {
                holdRunnable?.let { mainHandler.removeCallbacks(it) }
                repeatRunnable?.let { mainHandler.removeCallbacks(it) }
                repeating = false
                background = null
            }

            setOnTouchListener { v, ev ->
                when (ev.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        activePendingCommit?.invoke()
                        activePendingCommit = null
                        startX = ev.rawX
                        swiped = false
                        repeating = false
                        repeatCount = 0
                        v.background = SoftGlassStyle.keyDrawable(context, prefs, isFn = true, isPressed = true)
                        holdRunnable = Runnable {
                            if (!swiped) {
                                repeating = true
                                repeatRunnable = object : Runnable {
                                    override fun run() {
                                        if (!repeating) return
                                        repeatCount++
                                        performHaptic(v)
                                        currentInputConnection?.deleteSurroundingText(1, 0)
                                        updateSuggestions()
                                        mainHandler.postDelayed(this, if (repeatCount >= 8) 42L else 72L)
                                    }
                                }
                                repeatRunnable!!.run()
                            }
                        }
                        mainHandler.postDelayed(holdRunnable!!, 300L)
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        if (!swiped && !repeating && startX - ev.rawX > SoftGlassStyle.dp(context, 28f)) {
                            swiped = true
                            stopAll()
                            performHaptic(v)
                            deleteLastWord()
                        }
                        true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        if (!swiped && !repeating && ev.actionMasked == MotionEvent.ACTION_UP) {
                            performHaptic(v)
                            currentInputConnection?.deleteSurroundingText(1, 0)
                            updateSuggestions()
                        }
                        stopAll()
                        true
                    }
                    else -> false
                }
            }
        }
    }

    private fun buildSpaceKey(heightPx: Int, gapPx: Int): TextView {
        val label = if (isVietnamese) "VNI Glass" else "English"
        return TextView(this).apply {
            text = label
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            background = SoftGlassStyle.spacebarDrawable(context, prefs)
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 4.4f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }

            var startX = 0f
            var accumX = 0f
            var moved = false
            var trackpad = false
            var holdRunnable: Runnable? = null

            fun reset(v: View) {
                holdRunnable?.let { mainHandler.removeCallbacks(it) }
                trackpad = false
                text = label
                v.background = SoftGlassStyle.spacebarDrawable(context, prefs, isPressed = false)
            }

            setOnTouchListener { v, ev ->
                when (ev.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        activePendingCommit?.invoke()
                        activePendingCommit = null
                        startX = ev.rawX
                        accumX = 0f
                        moved = false
                        trackpad = false
                        v.background = SoftGlassStyle.spacebarDrawable(context, prefs, isPressed = true)
                        holdRunnable = Runnable {
                            trackpad = true
                            text = "◄  Di chuyển con trỏ  ►"
                            performHaptic(v)
                        }
                        mainHandler.postDelayed(holdRunnable!!, 220L)
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = ev.rawX - startX
                        val stepPx = SoftGlassStyle.dp(context, 12f).toFloat()
                        if (!trackpad && abs(dx) >= stepPx) {
                            trackpad = true
                            holdRunnable?.let { mainHandler.removeCallbacks(it) }
                            text = "◄  Di chuyển con trỏ  ►"
                        }
                        if (trackpad && abs(dx - accumX) >= stepPx) {
                            val dir = if (dx > accumX) KeyEvent.KEYCODE_DPAD_RIGHT else KeyEvent.KEYCODE_DPAD_LEFT
                            accumX = dx
                            moved = true
                            currentInputConnection?.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, dir))
                            currentInputConnection?.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, dir))
                        }
                        true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        if (!moved && !trackpad && ev.actionMasked == MotionEvent.ACTION_UP) {
                            performHaptic(v)
                            commitTypedChar(" ")
                        }
                        reset(v)
                        true
                    }
                    else -> false
                }
            }
        }
    }

    private fun animateLiveIcon(v: View, rotate: Boolean = false) {
        v.animate().cancel()
        v.scaleX = 0.86f
        v.scaleY = 0.86f
        val anim = v.animate().scaleX(1f).scaleY(1f).setDuration(160L)
        if (rotate) anim.rotationBy(45f)
        anim.start()
    }

    private fun buildFlatFnKey(
        label: String,
        weight: Float,
        heightPx: Int,
        gapPx: Int,
        onClick: () -> Unit
    ): TextView = TextView(this).apply {
        text = label
        gravity = Gravity.CENTER
        setTextColor(SoftGlassStyle.textColor(prefs))
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
        layoutParams = LinearLayout.LayoutParams(0, heightPx, weight).apply {
            setMargins(gapPx / 2, 0, gapPx / 2, 0)
        }
        setOnClickListener {
            performHaptic(this)
            animateLiveIcon(this)
            onClick()
        }
    }

    private fun buildFlatCharKey(
        rawKey: String,
        display: String,
        heightPx: Int,
        gapPx: Int,
        weight: Float
    ): FrameLayout = buildCharKey(rawKey, display, heightPx, gapPx, weight = weight).apply {
        background = null
    }

    private fun buildGlobeCommaKey(heightPx: Int, gapPx: Int): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.05f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }
        val globeIv = ImageView(this).apply {
            setImageResource(R.drawable.ic_key_globe)
            imageTintList = ColorStateList.valueOf(SoftGlassStyle.textColor(prefs))
            val s = SoftGlassStyle.dp(context, 16f)
            layoutParams = LinearLayout.LayoutParams(s, s)
        }
        val commaTv = TextView(this).apply {
            text = ","
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
            includeFontPadding = false
        }
        box.addView(globeIv)
        box.addView(commaTv)

        var longPressed = false
        var lpRun: Runnable? = null
        box.setOnTouchListener { v, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    longPressed = false
                    performHaptic(v)
                    animateLiveIcon(v)
                    lpRun = Runnable {
                        longPressed = true
                        isVietnamese = !isVietnamese
                        rebuildKeyboardRows()
                        updateSuggestions()
                    }
                    mainHandler.postDelayed(lpRun!!, 280L)
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    lpRun?.let { mainHandler.removeCallbacks(it) }
                    if (!longPressed && ev.actionMasked == MotionEvent.ACTION_UP) {
                        commitTypedChar(",")
                    }
                    true
                }
                else -> false
            }
        }
        return box
    }

    private fun buildLiveEnterKey(heightPx: Int, gapPx: Int): FrameLayout {
        val actionId = currentInputEditorInfo?.imeOptions?.and(EditorInfo.IME_MASK_ACTION) ?: EditorInfo.IME_ACTION_NONE
        val iconRes = if (prefs.enterAlwaysNewline) {
            R.drawable.ic_key_enter
        } else {
            when (actionId) {
                EditorInfo.IME_ACTION_SEARCH -> R.drawable.ic_key_search
                EditorInfo.IME_ACTION_SEND -> R.drawable.ic_key_send
                EditorInfo.IME_ACTION_DONE -> R.drawable.ic_key_done
                else -> R.drawable.ic_key_enter
            }
        }
        val box = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.45f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
            setOnClickListener {
                performHaptic(this)
                animateLiveIcon(this)
                sendEnterKey()
            }
        }
        val iv = ImageView(this).apply {
            setImageResource(iconRes)
            imageTintList = ColorStateList.valueOf(Color.parseColor("#3B82F6"))
            val s = SoftGlassStyle.dp(context, 25f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        box.addView(iv)
        return box
    }

    private fun buildFnKey(
        label: String,
        weight: Float,
        heightPx: Int,
        gapPx: Int,
        isAccent: Boolean = false,
        onClick: () -> Unit
    ): TextView = TextView(this).apply {
        text = label
        gravity = Gravity.CENTER
        setTextColor(if (isAccent) Color.WHITE else SoftGlassStyle.textColor(prefs))
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        setTypeface(null, Typeface.BOLD)
        background = SoftGlassStyle.keyDrawable(context, prefs, isFn = !isAccent, isAccent = isAccent)
        layoutParams = LinearLayout.LayoutParams(0, heightPx, weight).apply {
            setMargins(gapPx / 2, 0, gapPx / 2, 0)
        }
        setOnClickListener {
            performHaptic(this)
            onClick()
        }
    }

    // ---------------------------------------------------------
    // Floating Key Preview Popup & Long-Press Grid Popup
    // ---------------------------------------------------------
    private fun showKeyPreview(anchor: View, label: String) {
        if (previewPopup == null) {
            previewTextView = TextView(this).apply {
                gravity = Gravity.CENTER
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
                setTypeface(null, Typeface.BOLD)
            }
            previewPopup = PopupWindow(
                previewTextView,
                SoftGlassStyle.dp(this, 50f),
                SoftGlassStyle.dp(this, 58f),
                false
            ).apply {
                isTouchable = false
                elevation = SoftGlassStyle.dp(this@VniGlassImeService, 8f).toFloat()
            }
        }
        previewTextView?.apply {
            text = label
            setTextColor(SoftGlassStyle.textColor(prefs))
            background = SoftGlassStyle.popupDrawable(context, prefs)
        }
        val loc = IntArray(2)
        anchor.getLocationInWindow(loc)
        val x = loc[0] + (anchor.width - previewPopup!!.width) / 2
        val y = loc[1] - previewPopup!!.height - SoftGlassStyle.dp(this, 6f)
        val pop = previewPopup ?: return
        val safeY = y.coerceAtLeast(0)
        if (pop.isShowing) {
            pop.update(x, safeY, -1, -1)
        } else {
            pop.showAtLocation(rootDock, Gravity.NO_GRAVITY, x, safeY)
        }
    }

    private fun hideKeyPreview() {
        previewPopup?.dismiss()
    }

    private fun openLongPressGrid(anchor: View, rawKey: String, isUpper: Boolean) {
        val base = longPressMap[rawKey.lowercase()] ?: return
        val opts = base.map { if (isUpper && it.length == 1) it.uppercase() else it }
        val cols = if (opts.size > 5) 5 else opts.size
        val ordered = opts.chunked(cols).reversed().flatten()

        val grid = GridLayout(this).apply {
            columnCount = cols
            background = SoftGlassStyle.popupDrawable(context, prefs)
            val p = SoftGlassStyle.dp(context, 6f)
            setPadding(p, p, p, p)
        }

        lpCells.clear()
        val cellW = SoftGlassStyle.dp(this, 42f)
        val cellH = SoftGlassStyle.dp(this, 44f)
        ordered.forEach { ch ->
            val tv = TextView(this).apply {
                text = ch
                gravity = Gravity.CENTER
                setTextColor(SoftGlassStyle.textColor(prefs))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f)
                layoutParams = GridLayout.LayoutParams().apply {
                    width = cellW
                    height = cellH
                    val m = SoftGlassStyle.dp(context, 2f)
                    setMargins(m, m, m, m)
                }
            }
            lpCells.add(tv)
            grid.addView(tv)
        }

        lpSelectedIdx = ordered.indexOf(opts.first()).coerceAtLeast(0)
        highlightLpCell(lpSelectedIdx)

        grid.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED)
        val popW = grid.measuredWidth
        val popH = grid.measuredHeight

        lpPopup?.dismiss()
        lpPopup = PopupWindow(grid, popW, popH, false).apply {
            isTouchable = false
            elevation = SoftGlassStyle.dp(this@VniGlassImeService, 10f).toFloat()
        }

        val loc = IntArray(2)
        anchor.getLocationInWindow(loc)
        val screenW = resources.displayMetrics.widthPixels
        val x = (loc[0] + (anchor.width - popW) / 2).coerceIn(
            SoftGlassStyle.dp(this, 8f),
            (screenW - popW - SoftGlassStyle.dp(this, 8f)).coerceAtLeast(0)
        )
        val y = (loc[1] - popH - SoftGlassStyle.dp(this, 8f)).coerceAtLeast(0)
        lpPopup?.showAtLocation(rootDock, Gravity.NO_GRAVITY, x, y)
    }

    private fun highlightLpCell(idx: Int) {
        lpCells.forEachIndexed { i, tv ->
            if (i == idx) {
                tv.background = SoftGlassStyle.keyDrawable(this, prefs, isAccent = true)
                tv.setTextColor(Color.WHITE)
            } else {
                tv.background = null
                tv.setTextColor(SoftGlassStyle.textColor(prefs))
            }
        }
    }

    private fun updateLongPressHover(rawX: Float, rawY: Float) {
        if (lpCells.isEmpty()) return
        val hyst = SoftGlassStyle.dp(this, 5f).toFloat()
        lpCells.getOrNull(lpSelectedIdx)?.let { cur ->
            val loc = IntArray(2)
            cur.getLocationOnScreen(loc)
            if (rawX >= loc[0] - hyst && rawX <= loc[0] + cur.width + hyst &&
                rawY >= loc[1] - hyst && rawY <= loc[1] + cur.height + hyst
            ) {
                lpHoverRunnable?.let { mainHandler.removeCallbacks(it) }
                lpPendingIdx = -1
                return
            }
        }

        var bestIdx = -1
        var bestDist = Float.MAX_VALUE
        val maxHalo = SoftGlassStyle.dp(this, 44f).toFloat()
        lpCells.forEachIndexed { i, cell ->
            val loc = IntArray(2)
            cell.getLocationOnScreen(loc)
            if (rawX >= loc[0] && rawX <= loc[0] + cell.width &&
                rawY >= loc[1] && rawY <= loc[1] + cell.height
            ) {
                bestIdx = i
                bestDist = 0f
                return@forEachIndexed
            }
            if (bestDist > 0f) {
                val d = hypot(rawX - (loc[0] + cell.width / 2f), rawY - (loc[1] + cell.height / 2f))
                if (d < bestDist && d <= maxHalo) {
                    bestDist = d
                    bestIdx = i
                }
            }
        }

        if (bestIdx == -1 || bestIdx == lpSelectedIdx) return
        if (bestIdx != lpPendingIdx) {
            lpHoverRunnable?.let { mainHandler.removeCallbacks(it) }
            lpPendingIdx = bestIdx
            val target = bestIdx
            lpHoverRunnable = Runnable {
                if (lpPendingIdx == target) {
                    lpSelectedIdx = target
                    highlightLpCell(target)
                    lpPendingIdx = -1
                }
            }
            mainHandler.postDelayed(lpHoverRunnable!!, prefs.lpSlideDelayMs.toLong())
        }
    }

    private fun closeLongPressGrid() {
        lpHoverRunnable?.let { mainHandler.removeCallbacks(it) }
        lpPendingIdx = -1
        lpPopup?.dismiss()
        lpCells.clear()
    }

    // ---------------------------------------------------------
    // Text Commit, VNI Processing & Suggestions
    // ---------------------------------------------------------
    private fun getCurrentWordBeforeCursor(): String {
        val before = currentInputConnection?.getTextBeforeCursor(40, 0)?.toString().orEmpty()
        val match = Regex("([A-Za-zÀ-ỹ0-9]+)$").find(before)
        return match?.value.orEmpty()
    }

    private fun getPreviousWordBeforeSpace(): String {
        val before = currentInputConnection?.getTextBeforeCursor(40, 0)?.toString().orEmpty()
        val match = Regex("([A-Za-zÀ-ỹ']+)\\s+$").find(before)
        return match?.groupValues?.getOrNull(1).orEmpty()
    }

    private fun scheduleSuggestionsUpdate() {
        sugDebounceRunnable?.let { mainHandler.removeCallbacks(it) }
        sugDebounceRunnable = Runnable { updateSuggestions() }
        mainHandler.postDelayed(sugDebounceRunnable!!, 45L)
    }

    private fun commitTypedChar(raw: String) {
        val ic = currentInputConnection ?: return
        val word = getCurrentWordBeforeCursor()

        ic.beginBatchEdit()
        try {
            if (raw.length == 1 && raw[0] in " .,!?;:" && isVietnamese && prefs.macrosEnabled && word.isNotEmpty()) {
                val expanded = VniEngine.expandMacro(word)
                if (expanded != null) {
                    ic.deleteSurroundingText(word.length, 0)
                    ic.commitText(expanded + raw, 1)
                    return
                }
            }

            if (isVietnamese && raw.length == 1 && (raw[0].isLetter() || raw[0].isDigit())) {
                val transformed = VniEngine.processKey(word, raw[0], prefs.modernTone, prefs.freeTone)
                if (transformed.startsWith(word) && transformed.length == word.length + 1) {
                    // Fast path: plain append without deleting previous characters!
                    ic.commitText(transformed.substring(word.length), 1)
                } else {
                    if (word.isNotEmpty()) ic.deleteSurroundingText(word.length, 0)
                    ic.commitText(transformed, 1)
                }
            } else {
                ic.commitText(raw, 1)
            }
        } finally {
            ic.endBatchEdit()
        }

        if (shiftState == 1 && raw.length == 1 && raw[0].isLetter()) {
            shiftState = 0
            refreshKeyCaseInPlace()
        }
        scheduleSuggestionsUpdate()
    }

    private fun deleteLastWord() {
        val ic = currentInputConnection ?: return
        val before = ic.getTextBeforeCursor(40, 0)?.toString().orEmpty()
        val trimmed = before.replace(Regex("\\S+\\s*$"), "")
        val del = before.length - trimmed.length
        if (del > 0) ic.deleteSurroundingText(del, 0)
        updateSuggestions()
    }

    private fun sendEnterKey() {
        val ic = currentInputConnection ?: return
        val info = currentInputEditorInfo
        val isMultiLine = ((info?.inputType ?: 0) and InputType.TYPE_TEXT_FLAG_MULTI_LINE) != 0
        val noEnterAction = ((info?.imeOptions ?: 0) and EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0
        val actionId = info?.imeOptions?.and(EditorInfo.IME_MASK_ACTION) ?: EditorInfo.IME_ACTION_NONE

        if (prefs.enterAlwaysNewline || isMultiLine || noEnterAction) {
            ic.commitText("\n", 1)
            updateSuggestions()
            return
        }

        if (actionId != EditorInfo.IME_ACTION_NONE && actionId != EditorInfo.IME_ACTION_UNSPECIFIED) {
            ic.performEditorAction(actionId)
        } else {
            ic.commitText("\n", 1)
        }
        updateSuggestions()
    }

    private fun updateSuggestions() {
        suggestionStrip.removeAllViews()
        if (!prefs.predictionEnabled) {
            toolbarIconsRow.visibility = View.VISIBLE
            suggestionWrap.visibility = View.GONE
            return
        }

        val word = getCurrentWordBeforeCursor()
        val prev = if (word.isEmpty()) getPreviousWordBeforeSpace() else ""
        val items = PredictionEngine.suggest(word, prev, isVietnamese, prefs.macrosEnabled)

        if (items.isEmpty()) {
            toolbarIconsRow.visibility = View.VISIBLE
            suggestionWrap.visibility = View.GONE
            return
        }

        toolbarIconsRow.visibility = View.GONE
        suggestionWrap.visibility = View.VISIBLE

        items.forEachIndexed { idx, sug ->
            val col = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener {
                    performHaptic(this)
                    val ic = currentInputConnection ?: return@setOnClickListener
                    if (!sug.isNextWord && word.isNotEmpty()) {
                        ic.deleteSurroundingText(word.length, 0)
                    }
                    ic.commitText(sug.text + " ", 1)
                    updateSuggestions()
                }
            }
            val tv = TextView(this).apply {
                text = if (sug.isMacro) "⚡ ${sug.text}" else sug.text
                gravity = Gravity.CENTER
                maxLines = 1
                setTextColor(SoftGlassStyle.textColor(prefs))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
                if (idx == 0) setTypeface(null, Typeface.BOLD)
            }
            col.addView(tv)
            if (idx == 1) {
                col.addView(TextView(this).apply {
                    text = "•••"
                    gravity = Gravity.CENTER
                    setTextColor(SoftGlassStyle.subTextColor(prefs))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 9f)
                    includeFontPadding = false
                })
            }
            suggestionStrip.addView(col)
        }
    }

    private fun performHaptic(v: View) {
        if (!prefs.hapticEnabled) return
        try {
            val vibrator = cachedVibrator
            if (vibrator != null && vibrator.hasVibrator()) {
                val dur = prefs.hapticDurationMs.toLong().coerceIn(5L, 45L)
                val amp = prefs.hapticStrength.coerceIn(1, 255)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createOneShot(dur, amp))
                } else {
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(dur)
                }
                return
            }
        } catch (_: Throwable) {
        }
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
    }
}
