package com.vniglass.keyboard

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.inputmethodservice.InputMethodService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.math.abs
import kotlin.math.hypot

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

    // Local composing word buffer: eliminates per-keystroke Binder IPC & stale-read sticky letters
    private val composingWord = StringBuilder()

    private lateinit var rootWrapper: FrameLayout
    private lateinit var rootDock: LinearLayout
    private lateinit var previewOverlay: TextView
    private lateinit var topRimView: View
    private lateinit var toolbarIconsRow: LinearLayout
    private lateinit var suggestionWrap: LinearLayout
    private lateinit var suggestionStrip: LinearLayout
    private lateinit var subPanelContainer: LinearLayout
    private lateinit var textEditContainer: LinearLayout
    private lateinit var keyboardRowsContainer: KeyboardTouchContainer

    private val toolbarIconViews = mutableListOf<ImageView>()
    private var micPillView: FrameLayout? = null
    private var navBottomInsetPx: Int = 0
    private var sideCutoutInsetPx: Int = 0
    private var topBarView: View? = null

    private fun isLandscape(): Boolean =
        resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE

    private val letterKeyViews = mutableListOf<Pair<String, TextView>>()
    private var shiftIconView: ImageView? = null
    private var sugDebounceRunnable: Runnable? = null

    private var cachedNormalKeyBg: Drawable? = null
    private var cachedPressedKeyBg: Drawable? = null
    private var cachedFnPressedBg: Drawable? = null
    private var cachedSpaceNormalBg: Drawable? = null
    private var cachedSpacePressedBg: Drawable? = null

    private var lpPopup: PopupWindow? = null
    private val lpCells = mutableListOf<TextView>()
    private var lpSelectedIdx = 0
    private var lpPendingIdx = -1
    private var lpHoverRunnable: Runnable? = null

    private enum class LayoutMode { ALPHA, SYM1, SYM2 }
    private enum class KeyKind { CHAR, SHIFT, BACKSPACE, SPACE, GLOBE_COMMA, ENTER, FN }

    private data class KeyTarget(
        val view: View,
        val kind: KeyKind,
        val rawKey: String = "",
        val textView: TextView? = null,
        val isFlat: Boolean = false,
        val onAction: (() -> Unit)? = null,
        var normalBg: Drawable? = null,
        var pressedBg: Drawable? = null
    )

    private class PointerState(
        var target: KeyTarget,
        var startRawX: Float,
        var startRawY: Float,
        var accumX: Float = 0f,
        var committed: Boolean = false,
        var lpTriggered: Boolean = false,
        var passedDeadzone: Boolean = false,
        var swiped: Boolean = false,
        var repeating: Boolean = false,
        var repeatCount: Int = 0,
        var moved: Boolean = false,
        var trackpad: Boolean = false,
        var longPressed: Boolean = false,
        var holdRunnable: Runnable? = null,
        var repeatRunnable: Runnable? = null
    )

    private val registeredKeys = mutableListOf<KeyTarget>()
    private val activePointers = mutableMapOf<Int, PointerState>()
    private val reusableRect = Rect()
    private val reusableLoc = IntArray(2)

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
        LiveEmojiManager.syncIfNeeded(this, prefs)
    }

    override fun onEvaluateFullscreenMode(): Boolean = false

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (::rootDock.isInitialized) {
            lastVisualSignature = 0
            applyWindowBlurAndTheme()
            rebuildKeyboardRows()
            if (textEditMode) buildTextEditPanel()
        }
    }

    override fun onConfigureWindow(win: Window, isFullscreen: Boolean, isCandidatesOnly: Boolean) {
        super.onConfigureWindow(win, isFullscreen, isCandidatesOnly)
        if (!isFullscreen) {
            win.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            win.setGravity(Gravity.BOTTOM)
        }
    }

    override fun onComputeInsets(outInsets: Insets) {
        super.onComputeInsets(outInsets)
        if (prefs.floatingGlassMode && ::rootDock.isInitialized) {
            val decorH = window?.window?.decorView?.height ?: 0
            if (decorH > 0) {
                // Keep app content behind keyboard un-pushed so live feed/chat blurs directly under the glass!
                outInsets.contentTopInsets = decorH
                outInsets.visibleTopInsets = (decorH - rootWrapper.height).coerceAtLeast(0)
                outInsets.touchableInsets = Insets.TOUCHABLE_INSETS_VISIBLE
            }
        }
    }

    override fun onCreateInputView(): View {
        rootWrapper = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            clipChildren = false
            clipToPadding = false
            isHapticFeedbackEnabled = true
        }

        rootDock = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setPadding(0, 0, 0, SoftGlassStyle.dp(context, prefs.bottomChinDp.toFloat()))
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootDock) { _, insets ->
            val nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            navBottomInsetPx = nav.bottom
            sideCutoutInsetPx = maxOf(cut.left, cut.right, nav.left, nav.right)
            applyDockPadding()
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
        topBarView = topBar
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

        keyboardRowsContainer = KeyboardTouchContainer(this).apply {
            orientation = LinearLayout.VERTICAL
            clipChildren = false
            clipToPadding = false
            setPadding(
                SoftGlassStyle.dp(context, 5f),
                0,
                SoftGlassStyle.dp(context, 5f),
                SoftGlassStyle.dp(context, 6f)
            )
        }
        rootDock.addView(keyboardRowsContainer)

        // Zero-IPC in-window floating key preview overlay (true 120Hz GPU translation)
        previewOverlay = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
            setTypeface(null, Typeface.BOLD)
            elevation = SoftGlassStyle.dp(context, 8f).toFloat()
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                SoftGlassStyle.dp(context, 50f),
                SoftGlassStyle.dp(context, 56f),
                Gravity.TOP or Gravity.START
            )
        }

        rootWrapper.addView(rootDock)
        rootWrapper.addView(previewOverlay)

        applyWindowBlurAndTheme()
        rebuildKeyboardRows()
        return rootWrapper
    }

    private var lastVisualSignature: Int = 0
    private var enterKeyIconView: ImageView? = null

    private fun resolveEnterIconRes(info: EditorInfo?): Int {
        val imeOpts = info?.imeOptions ?: 0
        val inputType = info?.inputType ?: 0
        val actionId = imeOpts and EditorInfo.IME_MASK_ACTION
        val isMultiLine = (inputType and InputType.TYPE_TEXT_FLAG_MULTI_LINE) != 0
        val noEnterAction = (imeOpts and EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0

        // Search & Go bars ALWAYS adapt regardless of enterAlwaysNewline
        if (actionId == EditorInfo.IME_ACTION_SEARCH) return R.drawable.ic_key_search
        if (actionId == EditorInfo.IME_ACTION_GO) return R.drawable.ic_key_search

        // Multi-line editors (notes/chat) or explicit newline preference show Enter
        if (isMultiLine || noEnterAction || prefs.enterAlwaysNewline) {
            return R.drawable.ic_key_enter
        }

        return when (actionId) {
            EditorInfo.IME_ACTION_SEND -> R.drawable.ic_key_send
            EditorInfo.IME_ACTION_DONE -> R.drawable.ic_key_done
            EditorInfo.IME_ACTION_NEXT, EditorInfo.IME_ACTION_PREVIOUS -> R.drawable.ic_key_send
            else -> R.drawable.ic_key_enter
        }
    }

    private fun updateEnterKeyIcon(info: EditorInfo? = currentInputEditorInfo) {
        enterKeyIconView?.setImageResource(resolveEnterIconRes(info))
    }

    private fun computeVisualSignature(): Int {
        var h = if (prefs.isDarkActive(this)) 1 else 0
        h = 31 * h + prefs.blurRadius
        h = 31 * h + prefs.glassOpacity
        h = 31 * h + prefs.keyOpacity
        h = 31 * h + prefs.keySizePct
        h = 31 * h + prefs.bottomChinDp
        h = 31 * h + prefs.scrimPreset
        h = 31 * h + (if (prefs.floatingGlassMode) 1 else 0)
        h = 31 * h + (if (prefs.ambientLightMesh) 1 else 0)
        h = 31 * h + (if (prefs.softScatter) 1 else 0)
        h = 31 * h + (if (prefs.numberRow) 1 else 0)
        h = 31 * h + (if (prefs.highRefreshRate) 1 else 0)
        h = 31 * h + navBottomInsetPx
        h = 31 * h + sideCutoutInsetPx
        h = 31 * h + (if (isLandscape()) 1 else 0)
        return h
    }

    private var isRefreshRateBoosted: Boolean = false
    private var cachedBestModeId: Int = -1
    private var cachedBestRefreshRate: Float = 0f
    private val idleRefreshRunnable = Runnable { releaseHighRefreshRate() }

    private fun isBatterySaverOn(): Boolean {
        return try {
            (getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isPowerSaveMode == true
        } catch (_: Throwable) {
            false
        }
    }

    private fun boostRefreshRateTemporarily() {
        val win = window?.window ?: return
        if (!prefs.highRefreshRate || isBatterySaverOn()) {
            if (isRefreshRateBoosted) releaseHighRefreshRate()
            return
        }
        mainHandler.removeCallbacks(idleRefreshRunnable)
        if (!isRefreshRateBoosted) {
            applyHighRefreshRate(win)
        }
        mainHandler.postDelayed(idleRefreshRunnable, 1500L)
    }

    private fun releaseHighRefreshRate() {
        mainHandler.removeCallbacks(idleRefreshRunnable)
        if (!isRefreshRateBoosted) return
        isRefreshRateBoosted = false
        val win = window?.window ?: return
        try {
            if (win.attributes.preferredDisplayModeId != 0 || win.attributes.preferredRefreshRate != 0f) {
                win.attributes = win.attributes.apply {
                    preferredDisplayModeId = 0
                    preferredRefreshRate = 0f
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun applyHighRefreshRate(win: Window) {
        if (!prefs.highRefreshRate || isBatterySaverOn()) {
            releaseHighRefreshRate()
            return
        }
        try {
            if (cachedBestModeId <= 0) {
                val disp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    win.decorView.display ?: display
                } else null
                val currentMode = disp?.mode ?: return
                val bestMode = disp.supportedModes
                    .filter { it.physicalWidth == currentMode.physicalWidth && it.physicalHeight == currentMode.physicalHeight }
                    .maxByOrNull { it.refreshRate } ?: return
                cachedBestModeId = bestMode.modeId
                cachedBestRefreshRate = bestMode.refreshRate
            }
            if (win.attributes.preferredDisplayModeId != cachedBestModeId) {
                win.attributes = win.attributes.apply {
                    preferredDisplayModeId = cachedBestModeId
                    preferredRefreshRate = cachedBestRefreshRate
                }
            }
            isRefreshRateBoosted = true
        } catch (_: Throwable) {
        }
    }

    override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
        super.onStartInputView(info, restarting)
        PredictionEngine.ensureLoaded(this)
        composingWord.setLength(0)
        clearAllPointers()
        val sig = computeVisualSignature()
        if (sig != lastVisualSignature) {
            lastVisualSignature = sig
            applyWindowBlurAndTheme()
            rebuildKeyboardRows()
        } else {
            boostRefreshRateTemporarily()
        }
        updateEnterKeyIcon(info)
        updateSuggestions()
    }

    override fun onFinishInputView(finishingInput: Boolean) {
        releaseHighRefreshRate()
        flushComposing()
        clearAllPointers()
        hideKeyPreview()
        closeLongPressGrid()
        super.onFinishInputView(finishingInput)
    }

    override fun onUpdateSelection(
        oldSelStart: Int,
        oldSelEnd: Int,
        newSelStart: Int,
        newSelEnd: Int,
        candidatesStart: Int,
        candidatesEnd: Int
    ) {
        super.onUpdateSelection(oldSelStart, oldSelEnd, newSelStart, newSelEnd, candidatesStart, candidatesEnd)
        if (composingWord.isNotEmpty() &&
            (candidatesStart == -1 || newSelStart != candidatesEnd || newSelStart != newSelEnd)
        ) {
            composingWord.setLength(0)
            currentInputConnection?.finishComposingText()
            scheduleSuggestionsUpdate()
        }
    }

    private fun applyDockPadding() {
        val land = isLandscape()
        val bottomPad = if (land) {
            maxOf(navBottomInsetPx, SoftGlassStyle.dp(this, 4f))
        } else {
            val chinPx = SoftGlassStyle.dp(this, prefs.bottomChinDp.toFloat())
            maxOf(chinPx, navBottomInsetPx + SoftGlassStyle.dp(this, 10f))
        }
        val sidePad = if (land) {
            maxOf(sideCutoutInsetPx + SoftGlassStyle.dp(this, 8f), SoftGlassStyle.dp(this, 36f))
        } else {
            SoftGlassStyle.dp(this, if (prefs.floatingGlassMode) 8f else 4f)
        }
        rootDock.setPadding(sidePad, 0, sidePad, bottomPad)
        topBarView?.let { tb ->
            val targetH = SoftGlassStyle.dp(this, if (land) 34f else 46f)
            if (tb.layoutParams != null && tb.layoutParams.height != targetH) {
                tb.layoutParams.height = targetH
                tb.requestLayout()
            }
        }
    }

    private fun applyWindowBlurAndTheme() {
        val isDark = prefs.isDarkActive(this)
        val dockBg = SoftGlassStyle.dockBackground(this, prefs)
        applyDockPadding()
        topRimView.visibility = if (prefs.softScatter) View.VISIBLE else View.GONE
        topRimView.background = SoftGlassStyle.prismaticTopRim(this, prefs)
        val iconTint = ColorStateList.valueOf(SoftGlassStyle.textColor(this, prefs))
        toolbarIconViews.forEach { it.imageTintList = iconTint }
        micPillView?.background = SoftGlassStyle.pillDrawable(this, prefs)
        previewOverlay.setTextColor(SoftGlassStyle.textColor(this, prefs))
        previewOverlay.background = SoftGlassStyle.popupDrawable(this, prefs)

        val win = window?.window
        if (win != null) {
            win.setFormat(PixelFormat.TRANSLUCENT)
            win.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            win.clearFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
            win.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            win.setGravity(Gravity.BOTTOM)
            win.navigationBarColor = Color.TRANSPARENT
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                win.attributes = win.attributes.apply {
                    layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
            boostRefreshRateTemporarily()
            try {
                WindowInsetsControllerCompat(win, win.decorView).isAppearanceLightNavigationBars = !isDark
            } catch (_: Throwable) {
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val radius = prefs.blurRadius
                win.attributes = win.attributes.apply {
                    blurBehindRadius = 0
                    dimAmount = 0f
                }
                // Apply frosted glass drawable directly as windowBackground so setBackgroundBlurRadius
                // blurs ONLY inside the keyboard bounds and leaves the app above 100% sharp!
                win.setBackgroundDrawable(dockBg)
                rootDock.background = null
                win.setBackgroundBlurRadius(radius)
            } else {
                win.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                rootDock.background = dockBg
            }
        } else {
            rootDock.background = dockBg
        }
    }

    // ---------------------------------------------------------
    // Unified Zero-Deadzone Multi-Touch Container
    // ---------------------------------------------------------
    private inner class KeyboardTouchContainer(context: Context) : LinearLayout(context) {
        override fun onInterceptTouchEvent(ev: MotionEvent): Boolean = true

        override fun onTouchEvent(ev: MotionEvent): Boolean {
            boostRefreshRateTemporarily()
            getLocationOnScreen(reusableLoc)
            val originScreenX = reusableLoc[0].toFloat()
            val originScreenY = reusableLoc[1].toFloat()

            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                    val idx = ev.actionIndex
                    val pid = ev.getPointerId(idx)
                    val lx = ev.getX(idx)
                    val ly = ev.getY(idx)
                    val target = findNearestKey(lx, ly) ?: return true

                    // True two-thumb rollover: flush any earlier uncommitted CHAR pointer in exact press order
                    if (target.kind == KeyKind.CHAR || target.kind == KeyKind.SPACE || target.kind == KeyKind.BACKSPACE || target.kind == KeyKind.ENTER) {
                        activePointers.values.forEach { prev ->
                            if (prev.target.kind == KeyKind.CHAR && !prev.committed && !prev.lpTriggered) {
                                prev.holdRunnable?.let { mainHandler.removeCallbacks(it) }
                                prev.committed = true
                                setKeyPressedVisual(prev.target, false)
                                val ch = prev.target.textView?.text?.toString().orEmpty()
                                if (ch.isNotEmpty()) commitTypedChar(ch)
                            }
                        }
                    }

                    val state = PointerState(
                        target = target,
                        startRawX = originScreenX + lx,
                        startRawY = originScreenY + ly
                    )
                    activePointers[pid] = state
                    onKeyPointerDown(pid, state)
                }

                MotionEvent.ACTION_MOVE -> {
                    for (i in 0 until ev.pointerCount) {
                        val pid = ev.getPointerId(i)
                        val state = activePointers[pid] ?: continue
                        val lx = ev.getX(i)
                        val ly = ev.getY(i)
                        onKeyPointerMove(pid, state, lx, ly, originScreenX + lx, originScreenY + ly)
                    }
                }

                MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
                    val idx = ev.actionIndex
                    val pid = ev.getPointerId(idx)
                    val state = activePointers.remove(pid) ?: return true
                    onKeyPointerUp(state, cancelled = false)
                }

                MotionEvent.ACTION_CANCEL -> {
                    val copy = activePointers.values.toList()
                    activePointers.clear()
                    copy.forEach { onKeyPointerUp(it, cancelled = true) }
                }
            }
            return true
        }
    }

    private fun getBoundsInKeyboard(view: View, out: Rect) {
        var left = view.left
        var top = view.top
        var p: Any? = view.parent
        while (p is View && p !== keyboardRowsContainer) {
            left += p.left
            top += p.top
            p = p.parent
        }
        out.set(left, top, left + view.width, top + view.height)
    }

    private fun findNearestKey(localX: Float, localY: Float): KeyTarget? {
        var best: KeyTarget? = null
        var bestDistSq = Float.MAX_VALUE
        for (k in registeredKeys) {
            if (k.view.width <= 0 || k.view.height <= 0) continue
            getBoundsInKeyboard(k.view, reusableRect)
            if (localX >= reusableRect.left && localX <= reusableRect.right &&
                localY >= reusableRect.top && localY <= reusableRect.bottom
            ) {
                return k
            }
            val dx = when {
                localX < reusableRect.left -> reusableRect.left - localX
                localX > reusableRect.right -> localX - reusableRect.right
                else -> 0f
            }
            val dy = when {
                localY < reusableRect.top -> reusableRect.top - localY
                localY > reusableRect.bottom -> localY - reusableRect.bottom
                else -> 0f
            }
            val distSq = dx * dx + dy * dy
            if (distSq < bestDistSq) {
                bestDistSq = distSq
                best = k
            }
        }
        return best
    }

    private fun setKeyPressedVisual(target: KeyTarget, pressed: Boolean) {
        when (target.kind) {
            KeyKind.CHAR -> {
                if (!target.isFlat) {
                    val bg = if (pressed) {
                        target.pressedBg ?: (cachedPressedKeyBg?.constantState?.newDrawable()?.mutate()
                            ?: SoftGlassStyle.keyDrawable(this, prefs, isPressed = true)).also { target.pressedBg = it }
                    } else {
                        target.normalBg ?: (cachedNormalKeyBg?.constantState?.newDrawable()?.mutate()
                            ?: SoftGlassStyle.keyDrawable(this, prefs, isPressed = false)).also { target.normalBg = it }
                    }
                    if (target.view.background !== bg) target.view.background = bg
                }
            }
            KeyKind.BACKSPACE -> {
                val bg = if (pressed) {
                    target.pressedBg ?: (cachedFnPressedBg?.constantState?.newDrawable()?.mutate()
                        ?: SoftGlassStyle.keyDrawable(this, prefs, isFn = true, isPressed = true)).also { target.pressedBg = it }
                } else null
                if (target.view.background !== bg) target.view.background = bg
            }
            KeyKind.SPACE -> {
                val bg = if (pressed) {
                    target.pressedBg ?: (cachedSpacePressedBg?.constantState?.newDrawable()?.mutate()
                        ?: SoftGlassStyle.spacebarDrawable(this, prefs, isPressed = true)).also { target.pressedBg = it }
                } else {
                    target.normalBg ?: (cachedSpaceNormalBg?.constantState?.newDrawable()?.mutate()
                        ?: SoftGlassStyle.spacebarDrawable(this, prefs, isPressed = false)).also { target.normalBg = it }
                }
                if (target.view.background !== bg) target.view.background = bg
            }
            else -> {
                if (pressed) animateLiveIcon(target.view)
            }
        }
    }

    private fun onKeyPointerDown(pid: Int, state: PointerState) {
        val target = state.target
        setKeyPressedVisual(target, true)
        HapticHelper.tap(target.view, this, prefs)

        when (target.kind) {
            KeyKind.CHAR -> {
                val label = target.textView?.text?.toString().orEmpty()
                if (label.isNotEmpty()) showKeyPreview(target.view, label)
                if (longPressMap.containsKey(target.rawKey.lowercase())) {
                    val capturedUpper = label.isNotEmpty() && label != target.rawKey.lowercase()
                    val r = Runnable {
                        if (activePointers[pid] === state && !state.committed) {
                            state.lpTriggered = true
                            hideKeyPreview()
                            openLongPressGrid(target.view, target.rawKey, capturedUpper)
                        }
                    }
                    state.holdRunnable = r
                    mainHandler.postDelayed(r, 260L)
                }
            }
            KeyKind.BACKSPACE -> {
                val hold = Runnable {
                    if (activePointers[pid] === state && !state.swiped) {
                        state.repeating = true
                        val rep = object : Runnable {
                            override fun run() {
                                if (activePointers[pid] !== state || !state.repeating) return
                                state.repeatCount++
                                HapticHelper.tap(target.view, this@VniGlassImeService, prefs)
                                performDeleteAction()
                                mainHandler.postDelayed(this, if (state.repeatCount >= 6) 44L else 68L)
                            }
                        }
                        state.repeatRunnable = rep
                        rep.run()
                    }
                }
                state.holdRunnable = hold
                mainHandler.postDelayed(hold, 280L)
            }
            KeyKind.SPACE -> {
                val hold = Runnable {
                    if (activePointers[pid] === state) {
                        state.trackpad = true
                        (target.view as? TextView)?.text = "◄  Di chuyển con trỏ  ►"
                        HapticHelper.tap(target.view, this, prefs)
                    }
                }
                state.holdRunnable = hold
                mainHandler.postDelayed(hold, 220L)
            }
            KeyKind.GLOBE_COMMA -> {
                val hold = Runnable {
                    if (activePointers[pid] === state) {
                        state.longPressed = true
                        flushComposing()
                        isVietnamese = !isVietnamese
                        rebuildKeyboardRows()
                        updateSuggestions()
                    }
                }
                state.holdRunnable = hold
                mainHandler.postDelayed(hold, 280L)
            }
            else -> {}
        }
    }

    private fun onKeyPointerMove(
        pid: Int,
        state: PointerState,
        localX: Float,
        localY: Float,
        rawX: Float,
        rawY: Float
    ) {
        when (state.target.kind) {
            KeyKind.CHAR -> {
                if (state.lpTriggered) {
                    if (!state.passedDeadzone) {
                        val dz = SoftGlassStyle.dp(this, 16f).toFloat()
                        if (hypot(rawX - state.startRawX, rawY - state.startRawY) >= dz) {
                            state.passedDeadzone = true
                        }
                    }
                    if (state.passedDeadzone) {
                        updateLongPressHover(rawX, rawY)
                    }
                } else if (!state.committed) {
                    // Slide-correction: if thumb slides onto an adjacent CHAR key before lifting, track it cleanly
                    val movedDist = hypot(rawX - state.startRawX, rawY - state.startRawY)
                    if (movedDist > SoftGlassStyle.dp(this, 10f)) {
                        val newTarget = findNearestKey(localX, localY)
                        if (newTarget != null && newTarget.kind == KeyKind.CHAR && newTarget !== state.target) {
                            state.holdRunnable?.let { mainHandler.removeCallbacks(it) }
                            setKeyPressedVisual(state.target, false)
                            state.target = newTarget
                            state.startRawX = rawX
                            state.startRawY = rawY
                            setKeyPressedVisual(newTarget, true)
                            val label = newTarget.textView?.text?.toString().orEmpty()
                            if (label.isNotEmpty()) showKeyPreview(newTarget.view, label)
                            if (longPressMap.containsKey(newTarget.rawKey.lowercase())) {
                                val capturedUpper = label.isNotEmpty() && label != newTarget.rawKey.lowercase()
                                val r = Runnable {
                                    if (activePointers[pid] === state && !state.committed) {
                                        state.lpTriggered = true
                                        hideKeyPreview()
                                        openLongPressGrid(newTarget.view, newTarget.rawKey, capturedUpper)
                                    }
                                }
                                state.holdRunnable = r
                                mainHandler.postDelayed(r, 260L)
                            }
                        }
                    }
                }
            }
            KeyKind.BACKSPACE -> {
                if (!state.swiped && !state.repeating && state.startRawX - rawX > SoftGlassStyle.dp(this, 28f)) {
                    state.swiped = true
                    state.holdRunnable?.let { mainHandler.removeCallbacks(it) }
                    state.repeatRunnable?.let { mainHandler.removeCallbacks(it) }
                    HapticHelper.tap(state.target.view, this, prefs)
                    deleteLastWord()
                }
            }
            KeyKind.SPACE -> {
                val dx = rawX - state.startRawX
                val stepPx = SoftGlassStyle.dp(this, 12f).toFloat()
                if (!state.trackpad && abs(dx) >= stepPx) {
                    state.trackpad = true
                    state.holdRunnable?.let { mainHandler.removeCallbacks(it) }
                    (state.target.view as? TextView)?.text = "◄  Di chuyển con trỏ  ►"
                    flushComposing()
                }
                if (state.trackpad && abs(dx - state.accumX) >= stepPx) {
                    val dir = if (dx > state.accumX) KeyEvent.KEYCODE_DPAD_RIGHT else KeyEvent.KEYCODE_DPAD_LEFT
                    state.accumX = dx
                    state.moved = true
                    currentInputConnection?.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, dir))
                    currentInputConnection?.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, dir))
                }
            }
            else -> {}
        }
    }

    private fun onKeyPointerUp(state: PointerState, cancelled: Boolean) {
        state.holdRunnable?.let { mainHandler.removeCallbacks(it) }
        state.repeatRunnable?.let { mainHandler.removeCallbacks(it) }
        state.repeating = false
        setKeyPressedVisual(state.target, false)

        if (state.target.kind == KeyKind.SPACE) {
            (state.target.view as? TextView)?.text = if (isVietnamese) "N Keyboard" else "N Keyboard · EN"
        }

        val hasOtherCharPointer = activePointers.values.any { it.target.kind == KeyKind.CHAR && !it.committed }
        if (!hasOtherCharPointer) hideKeyPreview()

        if (cancelled) {
            if (state.lpTriggered) closeLongPressGrid()
            return
        }

        when (state.target.kind) {
            KeyKind.CHAR -> {
                if (state.lpTriggered) {
                    val chosen = lpCells.getOrNull(lpSelectedIdx)?.text?.toString()
                    closeLongPressGrid()
                    if (!chosen.isNullOrEmpty()) {
                        flushComposing()
                        currentInputConnection?.commitText(chosen, 1)
                        if (shiftState == 1 && chosen.length == 1 && chosen[0].isUpperCase()) {
                            shiftState = 0
                            refreshKeyCaseInPlace()
                        }
                        scheduleSuggestionsUpdate()
                    }
                } else if (!state.committed) {
                    state.committed = true
                    val ch = state.target.textView?.text?.toString().orEmpty()
                    if (ch.isNotEmpty()) commitTypedChar(ch)
                }
            }
            KeyKind.BACKSPACE -> {
                if (!state.swiped && !state.repeating) {
                    performDeleteAction()
                }
            }
            KeyKind.SPACE -> {
                if (!state.moved && !state.trackpad) {
                    commitTypedChar(" ")
                }
            }
            KeyKind.SHIFT -> {
                val now = System.currentTimeMillis()
                shiftState = if (now - lastShiftTap < 320L) {
                    if (shiftState == 2) 0 else 2
                } else {
                    if (shiftState == 0) 1 else 0
                }
                lastShiftTap = now
                refreshKeyCaseInPlace()
            }
            KeyKind.GLOBE_COMMA -> {
                if (!state.longPressed) {
                    commitTypedChar(",")
                }
            }
            KeyKind.ENTER -> {
                sendEnterKey()
            }
            KeyKind.FN -> {
                state.target.onAction?.invoke()
            }
        }
    }

    private fun clearAllPointers() {
        activePointers.values.forEach { st ->
            st.holdRunnable?.let { mainHandler.removeCallbacks(it) }
            st.repeatRunnable?.let { mainHandler.removeCallbacks(it) }
            st.repeating = false
        }
        activePointers.clear()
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

        val tint = ColorStateList.valueOf(SoftGlassStyle.textColor(this, prefs))

        val pillSize = SoftGlassStyle.dp(this, 38f)
        val micContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(pillSize, pillSize).apply {
                marginEnd = SoftGlassStyle.dp(context, 6f)
            }
            background = SoftGlassStyle.pillDrawable(context, prefs)
            setOnClickListener {
                prefs.hapticEnabled = !prefs.hapticEnabled
                HapticHelper.tap(this, this@VniGlassImeService, prefs, force = prefs.hapticEnabled)
                Toast.makeText(
                    this@VniGlassImeService,
                    if (prefs.hapticEnabled) "Đã bật rung phím" else "Đã tắt rung phím",
                    Toast.LENGTH_SHORT
                ).show()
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
                    HapticHelper.tap(this, this@VniGlassImeService, prefs)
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

        // Theme button cycles: Auto (0) -> Smoked Dark (1) -> Midnight Navy (2) -> Frost Light (3)
        toolbarIconsRow.addView(makeVectorBtn(R.drawable.ic_tb_theme) {
            prefs.scrimPreset = (prefs.scrimPreset + 1) % 4
            applyWindowBlurAndTheme()
            rebuildKeyboardRows()
            if (textEditMode) buildTextEditPanel()
            val label = when (prefs.scrimPreset) {
                0 -> "Đệm nền: Tự động theo hệ thống"
                1 -> "Đệm nền: Kính khói tối (Smoked Dark)"
                2 -> "Đệm nền: Xanh đêm (Midnight)"
                else -> "Đệm nền: Trắng sương (Frost Light)"
            }
            Toast.makeText(this, label, Toast.LENGTH_SHORT).show()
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
                HapticHelper.tap(this, this@VniGlassImeService, prefs)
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

        val emojiWrap = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(SoftGlassStyle.dp(context, 40f), SoftGlassStyle.dp(context, 38f))
            setOnClickListener {
                HapticHelper.tap(this, this@VniGlassImeService, prefs)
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
                                HapticHelper.tap(this, this@VniGlassImeService, prefs)
                                flushComposing()
                                prefs.recordRecentEmoji(em)
                                currentInputConnection?.commitText(em, 1)
                            }
                        }
                        grid.addView(tv)
                    }
                    for (i in 0 until tabRow.childCount) {
                        tabRow.getChildAt(i).alpha = if (i == selectedTab) 1f else 0.5f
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
                            HapticHelper.tap(this, this@VniGlassImeService, prefs)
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
                    setTextColor(SoftGlassStyle.textColor(context, prefs))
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
                            HapticHelper.tap(this, this@VniGlassImeService, prefs)
                            flushComposing()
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
            flushComposing()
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
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
            setPadding(0, 0, 0, SoftGlassStyle.dp(context, 8f))
            setOnClickListener {
                HapticHelper.tap(this, this@VniGlassImeService, prefs)
                setTextEditMode(false)
            }
        }
        textEditContainer.addView(header)

        val split = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                SoftGlassStyle.dp(context, 200f)
            )
        }

        val left = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
        }

        fun navBtn(sym: String, onClick: () -> Unit): TextView = TextView(this).apply {
            text = sym
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            val s = SoftGlassStyle.dp(context, 42f)
            layoutParams = LinearLayout.LayoutParams(s, s)
            setOnClickListener {
                HapticHelper.tap(this, this@VniGlassImeService, prefs)
                flushComposing()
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
            setTextColor(if (selectingText) Color.WHITE else SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            background = SoftGlassStyle.keyDrawable(context, prefs, isAccent = selectingText)
            setPadding(SoftGlassStyle.dp(context, 14f), 0, SoftGlassStyle.dp(context, 14f), 0)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                SoftGlassStyle.dp(context, 42f)
            )
            setOnClickListener {
                HapticHelper.tap(this, this@VniGlassImeService, prefs)
                selectingText = !selectingText
                background = SoftGlassStyle.keyDrawable(context, prefs, isAccent = selectingText)
                setTextColor(if (selectingText) Color.WHITE else SoftGlassStyle.textColor(context, prefs))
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

        val right = GridLayout(this).apply {
            columnCount = 2
            rowCount = 3
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
        }

        fun makeGridParams(): GridLayout.LayoutParams = GridLayout.LayoutParams().apply {
            width = 0
            height = 0
            columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
            rowSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
            val m = SoftGlassStyle.dp(this@VniGlassImeService, 4f)
            setMargins(m, m, m, m)
        }

        fun makeActionBtn(label: String, action: () -> Unit): TextView = TextView(this).apply {
            text = label
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            background = SoftGlassStyle.keyDrawable(context, prefs)
            layoutParams = makeGridParams()
            setOnClickListener {
                HapticHelper.tap(this, this@VniGlassImeService, prefs)
                flushComposing()
                action()
            }
        }

        // Dedicated Backspace (⌫) button in Chọn văn bản: deletes selected text cleanly + hold-to-repeat
        val delBtn = FrameLayout(this).apply {
            background = SoftGlassStyle.keyDrawable(context, prefs)
            layoutParams = makeGridParams()
            val iv = ImageView(context).apply {
                setImageResource(R.drawable.ic_key_backspace)
                imageTintList = ColorStateList.valueOf(SoftGlassStyle.textColor(context, prefs))
                val s = SoftGlassStyle.dp(context, 22f)
                layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
            }
            addView(iv)

            var repeatRun: Runnable? = null
            var holdRun: Runnable? = null
            setOnTouchListener { v, ev ->
                when (ev.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        v.background = SoftGlassStyle.keyDrawable(context, prefs, isPressed = true)
                        HapticHelper.tap(v, this@VniGlassImeService, prefs)
                        performDeleteAction()
                        holdRun = Runnable {
                            val rep = object : Runnable {
                                override fun run() {
                                    HapticHelper.tap(v, this@VniGlassImeService, prefs)
                                    performDeleteAction()
                                    mainHandler.postDelayed(this, 55L)
                                }
                            }
                            repeatRun = rep
                            rep.run()
                        }
                        mainHandler.postDelayed(holdRun!!, 300L)
                        true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        holdRun?.let { mainHandler.removeCallbacks(it) }
                        repeatRun?.let { mainHandler.removeCallbacks(it) }
                        v.background = SoftGlassStyle.keyDrawable(context, prefs)
                        true
                    }
                    else -> false
                }
            }
        }

        right.addView(makeActionBtn("Tất cả") { currentInputConnection?.performContextMenuAction(android.R.id.selectAll) })
        right.addView(delBtn)
        right.addView(makeActionBtn("Sao chép") { currentInputConnection?.performContextMenuAction(android.R.id.copy) })
        right.addView(makeActionBtn("Cắt") { currentInputConnection?.performContextMenuAction(android.R.id.cut) })
        right.addView(makeActionBtn("Dán") { currentInputConnection?.performContextMenuAction(android.R.id.paste) })
        right.addView(makeActionBtn("↵") { sendEnterKey() })

        split.addView(left)
        split.addView(right)
        textEditContainer.addView(split)
    }

    // ---------------------------------------------------------
    // Keyboard Rows + Soft Glass Keys
    // ---------------------------------------------------------
    private fun refreshKeyCaseInPlace() {
        val isUpper = layoutMode == LayoutMode.ALPHA && shiftState > 0
        letterKeyViews.forEach { (raw, tv) ->
            tv.text = if (isUpper) raw.uppercase() else raw
        }
        shiftIconView?.apply {
            setImageResource(if (shiftState > 0) R.drawable.ic_key_shift_on else R.drawable.ic_key_shift)
            imageTintList = ColorStateList.valueOf(
                if (shiftState == 2) Color.parseColor("#2563EB") else SoftGlassStyle.textColor(context, prefs)
            )
        }
    }

    private fun rebuildKeyboardRows() {
        clearAllPointers()
        registeredKeys.clear()
        letterKeyViews.clear()
        cachedNormalKeyBg = SoftGlassStyle.keyDrawable(this, prefs, isPressed = false)
        cachedPressedKeyBg = SoftGlassStyle.keyDrawable(this, prefs, isPressed = true)
        cachedFnPressedBg = SoftGlassStyle.keyDrawable(this, prefs, isFn = true, isPressed = true)
        cachedSpaceNormalBg = SoftGlassStyle.spacebarDrawable(this, prefs, isPressed = false)
        cachedSpacePressedBg = SoftGlassStyle.spacebarDrawable(this, prefs, isPressed = true)
        keyboardRowsContainer.removeAllViews()

        val land = isLandscape()
        val scale = prefs.keySizePct / 100f
        val keyH = SoftGlassStyle.dp(this, (if (land) 34f else 48f) * (if (land) scale.coerceIn(0.85f, 1.08f) else scale))
        val numH = SoftGlassStyle.dp(this, (if (land) 28f else 41f) * (if (land) scale.coerceIn(0.85f, 1.08f) else scale))
        val gap = SoftGlassStyle.dp(this, ((if (land) 5.5f else 4.5f) * scale).coerceAtLeast(3f))
        val rowGap = SoftGlassStyle.dp(this, ((if (land) 4f else 8f) * scale).coerceAtLeast(3f))

        if (prefs.numberRow && layoutMode == LayoutMode.ALPHA) {
            val row = makeRow(rowGap)
            (1..10).forEach { i ->
                val n = if (i == 10) "0" else i.toString()
                val hint = if (isVietnamese) vniNumHints[n].orEmpty() else ""
                row.addView(buildCharKey(n, n, numH, gap, isNum = true, microHint = hint))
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
                        flushComposing()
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

        val bottom = makeRow(0).apply {
            clipChildren = false
            clipToPadding = false
            setPadding(0, SoftGlassStyle.dp(context, 1f), 0, SoftGlassStyle.dp(context, 3f))
        }
        bottom.addView(buildFlatFnKey(if (layoutMode == LayoutMode.ALPHA) "?123" else "ABC", 1.35f, keyH, gap) {
            flushComposing()
            layoutMode = if (layoutMode == LayoutMode.ALPHA) LayoutMode.SYM1 else LayoutMode.ALPHA
            rebuildKeyboardRows()
        })
        bottom.addView(buildGlobeCommaKey(keyH, gap))
        bottom.addView(buildSpaceKey(keyH, gap))
        bottom.addView(buildCharKey(".", ".", keyH, gap, weight = 1.05f, isFlat = true))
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
        microHint: String = "",
        isFlat: Boolean = false
    ): FrameLayout {
        val box = FrameLayout(this).apply {
            background = if (isFlat) null else cachedNormalKeyBg?.constantState?.newDrawable()?.mutate()
                ?: SoftGlassStyle.keyDrawable(context, prefs)
            layoutParams = LinearLayout.LayoutParams(0, heightPx, weight).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }

        val scale = (prefs.keySizePct / 100f).coerceIn(0.86f, 1.16f)
        val tv = TextView(this).apply {
            text = display
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            val baseSp = if (isLandscape()) (if (isNum) 12.5f else 15.5f) else (if (isNum) 14f else 18.5f)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, baseSp * scale)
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
                setTextColor(SoftGlassStyle.subTextColor(context, prefs))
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

        registeredKeys.add(KeyTarget(box, KeyKind.CHAR, rawKey = rawKey, textView = tv, isFlat = isFlat))
        return box
    }

    private fun buildShiftKey(heightPx: Int, gapPx: Int): FrameLayout {
        val active = shiftState > 0
        val box = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.45f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }
        val iv = ImageView(this).apply {
            setImageResource(if (active) R.drawable.ic_key_shift_on else R.drawable.ic_key_shift)
            imageTintList = ColorStateList.valueOf(
                if (shiftState == 2) Color.parseColor("#2563EB") else SoftGlassStyle.textColor(context, prefs)
            )
            val s = SoftGlassStyle.dp(context, 23f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        shiftIconView = iv
        box.addView(iv)
        registeredKeys.add(KeyTarget(box, KeyKind.SHIFT))
        return box
    }

    private fun buildBackspaceKey(heightPx: Int, gapPx: Int): FrameLayout {
        val box = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.45f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
            val iv = ImageView(context).apply {
                setImageResource(R.drawable.ic_key_backspace)
                imageTintList = ColorStateList.valueOf(SoftGlassStyle.textColor(context, prefs))
                val s = SoftGlassStyle.dp(context, 24f)
                layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
            }
            addView(iv)
        }
        registeredKeys.add(KeyTarget(box, KeyKind.BACKSPACE))
        return box
    }

    private fun buildSpaceKey(heightPx: Int, gapPx: Int): TextView {
        val tv = TextView(this).apply {
            text = if (isVietnamese) "N Keyboard" else "N Keyboard · EN"
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            background = cachedSpaceNormalBg?.constantState?.newDrawable()?.mutate()
                ?: SoftGlassStyle.spacebarDrawable(context, prefs)
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 4.4f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }
        registeredKeys.add(KeyTarget(tv, KeyKind.SPACE, textView = tv))
        return tv
    }

    private fun animateLiveIcon(v: View, rotate: Boolean = false) {
        v.animate().cancel()
        v.scaleX = 0.88f
        v.scaleY = 0.88f
        val anim = v.animate().scaleX(1f).scaleY(1f).setDuration(140L)
        if (rotate) anim.rotationBy(45f)
        anim.start()
    }

    private fun buildFlatFnKey(
        label: String,
        weight: Float,
        heightPx: Int,
        gapPx: Int,
        onClick: () -> Unit
    ): TextView {
        val tv = TextView(this).apply {
            text = label
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
            layoutParams = LinearLayout.LayoutParams(0, heightPx, weight).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }
        registeredKeys.add(KeyTarget(tv, KeyKind.FN, onAction = onClick))
        return tv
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
            imageTintList = ColorStateList.valueOf(SoftGlassStyle.textColor(context, prefs))
            val s = SoftGlassStyle.dp(context, 16f)
            layoutParams = LinearLayout.LayoutParams(s, s)
        }
        val commaTv = TextView(this).apply {
            text = ","
            gravity = Gravity.CENTER
            setTextColor(SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
            includeFontPadding = false
        }
        box.addView(globeIv)
        box.addView(commaTv)
        registeredKeys.add(KeyTarget(box, KeyKind.GLOBE_COMMA))
        return box
    }

    private fun buildLiveEnterKey(heightPx: Int, gapPx: Int): FrameLayout {
        val iconRes = resolveEnterIconRes(currentInputEditorInfo)
        val box = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, heightPx, 1.45f).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }
        val iv = ImageView(this).apply {
            setImageResource(iconRes)
            imageTintList = ColorStateList.valueOf(Color.parseColor("#3B82F6"))
            val s = SoftGlassStyle.dp(context, 25f)
            layoutParams = FrameLayout.LayoutParams(s, s, Gravity.CENTER)
        }
        enterKeyIconView = iv
        box.addView(iv)
        registeredKeys.add(KeyTarget(box, KeyKind.ENTER))
        return box
    }

    private fun buildFnKey(
        label: String,
        weight: Float,
        heightPx: Int,
        gapPx: Int,
        isAccent: Boolean = false,
        onClick: () -> Unit
    ): TextView {
        val tv = TextView(this).apply {
            text = label
            gravity = Gravity.CENTER
            setTextColor(if (isAccent) Color.WHITE else SoftGlassStyle.textColor(context, prefs))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
            background = SoftGlassStyle.keyDrawable(context, prefs, isFn = !isAccent, isAccent = isAccent)
            layoutParams = LinearLayout.LayoutParams(0, heightPx, weight).apply {
                setMargins(gapPx / 2, 0, gapPx / 2, 0)
            }
        }
        registeredKeys.add(KeyTarget(tv, KeyKind.FN, onAction = onClick))
        return tv
    }

    // ---------------------------------------------------------
    // Zero-IPC In-Window Key Preview & Long-Press Grid Popup
    // ---------------------------------------------------------
    private fun showKeyPreview(anchor: View, label: String) {
        val anchorLoc = IntArray(2)
        val wrapperLoc = IntArray(2)
        anchor.getLocationInWindow(anchorLoc)
        rootWrapper.getLocationInWindow(wrapperLoc)

        val popW = SoftGlassStyle.dp(this, 50f)
        val popH = SoftGlassStyle.dp(this, 56f)
        val x = (anchorLoc[0] - wrapperLoc[0] + (anchor.width - popW) / 2f)
            .coerceIn(SoftGlassStyle.dp(this, 4f).toFloat(), (rootWrapper.width - popW - SoftGlassStyle.dp(this, 4f)).coerceAtLeast(0).toFloat())
        val y = (anchorLoc[1] - wrapperLoc[1] - popH - SoftGlassStyle.dp(this, 4f))
            .coerceAtLeast(SoftGlassStyle.dp(this, 2f))
            .toFloat()

        previewOverlay.text = label
        previewOverlay.translationX = x
        previewOverlay.translationY = y
        if (previewOverlay.visibility != View.VISIBLE) {
            previewOverlay.visibility = View.VISIBLE
        }
    }

    private fun hideKeyPreview() {
        if (::previewOverlay.isInitialized && previewOverlay.visibility != View.GONE) {
            previewOverlay.visibility = View.GONE
        }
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
                setTextColor(SoftGlassStyle.textColor(context, prefs))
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
                tv.setTextColor(SoftGlassStyle.textColor(this, prefs))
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
    // Zero-IPC Composing Buffer, Delete & Suggestions
    // ---------------------------------------------------------
    private fun flushComposing() {
        if (composingWord.isNotEmpty()) {
            currentInputConnection?.finishComposingText()
            composingWord.setLength(0)
        }
    }

    private fun getPreviousWordBeforeSpace(): String {
        val before = currentInputConnection?.getTextBeforeCursor(40, 0)?.toString().orEmpty()
        val match = Regex("([A-Za-zÀ-ỹ']+)\\s+$").find(before)
        return match?.groupValues?.getOrNull(1).orEmpty()
    }

    private fun scheduleSuggestionsUpdate() {
        sugDebounceRunnable?.let { mainHandler.removeCallbacks(it) }
        sugDebounceRunnable = Runnable { updateSuggestions() }
        mainHandler.postDelayed(sugDebounceRunnable!!, 50L)
    }

    private val trailingWordRegex = Regex("([A-Za-zÀ-ỹ]+)$")

    /**
     * Re-attaches the word immediately before the cursor into composingWord so the user can
     * backspace past a space (or tap at the end of a word) and immediately add VNI tones/diacritics.
     */
    private fun rehydrateWordBeforeCursor(ic: android.view.inputmethod.InputConnection): Boolean {
        val before = ic.getTextBeforeCursor(32, 0)?.toString().orEmpty()
        if (before.isEmpty()) return false
        val match = trailingWordRegex.find(before) ?: return false
        val word = match.groupValues[1]
        if (word.isEmpty() || word.length > 24) return false
        ic.beginBatchEdit()
        ic.deleteSurroundingText(word.length, 0)
        composingWord.setLength(0)
        composingWord.append(word)
        ic.setComposingText(word, 1)
        ic.endBatchEdit()
        return true
    }

    private fun commitTypedChar(raw: String) {
        val ic = currentInputConnection ?: return
        val ch = raw.firstOrNull() ?: return

        if (raw.length == 1 && ch in " .,!?;:") {
            val word = composingWord.toString()
            if (word.isNotEmpty()) {
                val prevBefore = getPreviousWordBeforeSpace()
                val expanded = if (isVietnamese && prefs.macrosEnabled) VniEngine.expandMacro(word) else null
                val finalWord = expanded ?: word
                composingWord.setLength(0)
                ic.commitText(finalWord + raw, 1)
                if (prefs.predictionEnabled) {
                    PredictionEngine.learn(this, finalWord, prevBefore)
                }
            } else {
                ic.commitText(raw, 1)
            }
            scheduleSuggestionsUpdate()
            return
        }

        if (layoutMode == LayoutMode.ALPHA && raw.length == 1 &&
            (ch.isLetter() || (isVietnamese && ch.isDigit()) || (!isVietnamese && ch == '\''))
        ) {
            if (isVietnamese) {
                if (composingWord.isEmpty()) {
                    rehydrateWordBeforeCursor(ic)
                }
                if (ch.isDigit() && composingWord.isEmpty()) {
                    ic.commitText(raw, 1)
                } else {
                    val transformed = VniEngine.processKey(composingWord.toString(), ch, prefs.modernTone, prefs.freeTone)
                    composingWord.setLength(0)
                    composingWord.append(transformed)
                    ic.setComposingText(transformed, 1)
                }
            } else {
                // English composing buffer: powers instant English predictions & next-word suggestions
                if (composingWord.isEmpty() && ch.isLetter()) {
                    rehydrateWordBeforeCursor(ic)
                }
                composingWord.append(ch)
                ic.setComposingText(composingWord.toString(), 1)
            }
        } else {
            flushComposing()
            ic.commitText(raw, 1)
        }

        if (shiftState == 1 && raw.length == 1 && ch.isLetter()) {
            shiftState = 0
            refreshKeyCaseInPlace()
        }
        scheduleSuggestionsUpdate()
    }

    private fun performDeleteAction() {
        val ic = currentInputConnection ?: return
        val selected = ic.getSelectedText(0)
        if (!selected.isNullOrEmpty()) {
            composingWord.setLength(0)
            ic.commitText("", 1)
            scheduleSuggestionsUpdate()
            return
        }
        if (composingWord.isNotEmpty()) {
            composingWord.deleteCharAt(composingWord.length - 1)
            if (composingWord.isEmpty()) {
                ic.setComposingText("", 1)
                ic.finishComposingText()
            } else {
                ic.setComposingText(composingWord.toString(), 1)
            }
            scheduleSuggestionsUpdate()
            return
        }
        // Synchronously delete 1 char before cursor (e.g. space), then immediately re-attach
        // the preceding word into composingWord so VNI tone keys work right away!
        val before = ic.getTextBeforeCursor(2, 0)?.toString().orEmpty()
        if (before.isNotEmpty()) {
            val delLen = if (before.length >= 2 && Character.isSurrogatePair(before[before.length - 2], before[before.length - 1])) 2 else 1
            ic.deleteSurroundingText(delLen, 0)
            rehydrateWordBeforeCursor(ic)
        } else {
            ic.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DEL))
            ic.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DEL))
        }
        scheduleSuggestionsUpdate()
    }

    private fun deleteLastWord() {
        val ic = currentInputConnection ?: return
        if (composingWord.isNotEmpty()) {
            composingWord.setLength(0)
            ic.setComposingText("", 1)
            ic.finishComposingText()
            scheduleSuggestionsUpdate()
            return
        }
        val before = ic.getTextBeforeCursor(40, 0)?.toString().orEmpty()
        val trimmed = before.replace(Regex("\\S+\\s*$"), "")
        val del = before.length - trimmed.length
        if (del > 0) ic.deleteSurroundingText(del, 0)
        scheduleSuggestionsUpdate()
    }

    private fun sendEnterKey() {
        val ic = currentInputConnection ?: return
        flushComposing()
        val info = currentInputEditorInfo
        val imeOpts = info?.imeOptions ?: 0
        val inputType = info?.inputType ?: 0
        val isMultiLine = (inputType and InputType.TYPE_TEXT_FLAG_MULTI_LINE) != 0
        val noEnterAction = (imeOpts and EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0
        val maskAction = imeOpts and EditorInfo.IME_MASK_ACTION
        val customActionId = info?.actionId ?: 0
        val effectiveAction = if (customActionId != 0) customActionId else maskAction
        val isSearchOrGo = maskAction == EditorInfo.IME_ACTION_SEARCH || maskAction == EditorInfo.IME_ACTION_GO

        // 1. Search / URL Go bars ALWAYS submit Search/Go (with KEYCODE_ENTER fallback for WebViews/browsers)
        if (isSearchOrGo) {
            val handled = ic.performEditorAction(effectiveAction)
            if (!handled) {
                sendDownUpKeyEvents(KeyEvent.KEYCODE_ENTER)
            }
            scheduleSuggestionsUpdate()
            return
        }

        // 2. Multi-line fields (chat/notes) or explicit newline preference insert newline
        if (isMultiLine || noEnterAction || prefs.enterAlwaysNewline) {
            ic.commitText("\n", 1)
            scheduleSuggestionsUpdate()
            return
        }

        // 3. Single-line Send / Done / Next / Previous fields execute their editor action
        if (effectiveAction != EditorInfo.IME_ACTION_NONE && effectiveAction != EditorInfo.IME_ACTION_UNSPECIFIED) {
            val handled = ic.performEditorAction(effectiveAction)
            if (!handled) {
                sendDownUpKeyEvents(KeyEvent.KEYCODE_ENTER)
            }
        } else {
            ic.commitText("\n", 1)
        }
        scheduleSuggestionsUpdate()
    }

    private fun updateSuggestions() {
        suggestionStrip.removeAllViews()
        if (!prefs.predictionEnabled) {
            toolbarIconsRow.visibility = View.VISIBLE
            suggestionWrap.visibility = View.GONE
            return
        }

        val word = composingWord.toString()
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
                    HapticHelper.tap(this, this@VniGlassImeService, prefs)
                    val ic = currentInputConnection ?: return@setOnClickListener
                    composingWord.setLength(0)
                    ic.commitText(sug.text + " ", 1)
                    updateSuggestions()
                }
            }
            val tv = TextView(this).apply {
                text = if (sug.isMacro) "⚡ ${sug.text}" else sug.text
                gravity = Gravity.CENTER
                maxLines = 1
                setTextColor(SoftGlassStyle.textColor(context, prefs))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
                if (idx == 0) setTypeface(null, Typeface.BOLD)
            }
            col.addView(tv)
            if (idx == 1) {
                col.addView(TextView(this).apply {
                    text = "•••"
                    gravity = Gravity.CENTER
                    setTextColor(SoftGlassStyle.subTextColor(context, prefs))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 9f)
                    includeFontPadding = false
                })
            }
            suggestionStrip.addView(col)
        }
    }
}
