package com.vniglass.keyboard

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

class SettingsActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)

        val versionName = try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.1"
        } catch (_: Throwable) {
            "1.1"
        }

        val scroll = ScrollView(this)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val p = SoftGlassStyle.dp(this@SettingsActivity, 18f)
            setPadding(p, p, p, p)
        }
        scroll.addView(root)

        fun addTitle(text: String) {
            root.addView(TextView(this).apply {
                this.text = text
                textSize = 20f
                setPadding(0, SoftGlassStyle.dp(context, 6f), 0, SoftGlassStyle.dp(context, 10f))
            })
        }

        fun addButton(label: String, onClick: () -> Unit) {
            root.addView(Button(this).apply {
                text = label
                setOnClickListener { onClick() }
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = SoftGlassStyle.dp(context, 8f) }
            })
        }

        fun addSlider(
            title: String,
            min: Int,
            max: Int,
            current: Int,
            unit: String,
            previewHaptic: Boolean = false,
            onChange: (Int) -> Unit
        ) {
            val tv = TextView(this).apply { text = "$title: $current$unit" }
            val sb = SeekBar(this).apply {
                this.max = max - min
                progress = (current - min).coerceIn(0, max - min)
                setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                    override fun onProgressChanged(s: SeekBar?, p: Int, fromUser: Boolean) {
                        val v = min + p
                        tv.text = "$title: $v$unit"
                        onChange(v)
                    }
                    override fun onStartTrackingTouch(s: SeekBar?) {}
                    override fun onStopTrackingTouch(s: SeekBar?) {
                        if (previewHaptic) HapticHelper.tap(s, this@SettingsActivity, prefs, force = true)
                    }
                })
            }
            root.addView(tv)
            root.addView(sb)
        }

        fun addToggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
            root.addView(Switch(this).apply {
                text = label
                isChecked = checked
                setPadding(0, SoftGlassStyle.dp(context, 8f), 0, SoftGlassStyle.dp(context, 8f))
                setOnCheckedChangeListener { _, isChecked -> onChange(isChecked) }
            })
        }

        addTitle("VNI Glass Keyboard v$versionName")

        addButton("1. Bật VNI Glass trong Cài đặt bàn phím") {
            startActivity(Intent(Settings.ACTION_INPUT_METHOD_SETTINGS))
        }
        addButton("2. Chọn VNI Glass làm bàn phím mặc định") {
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
            imm.showInputMethodPicker()
        }
        addButton("3. Cập nhật kho Emoji mới (Real-time)") {
            Toast.makeText(this, "Đang tải danh sách Emoji mới nhất...", Toast.LENGTH_SHORT).show()
            LiveEmojiManager.syncIfNeeded(this, prefs, force = true) { ok, count ->
                val msg = if (ok) "Đã cập nhật $count Emoji tương thích!" else "Không kết nối được, đang dùng kho offline."
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            }
        }

        // 4-way Backdrop Scrim customization
        val scrimStatusTv = TextView(this).apply {
            setPadding(0, SoftGlassStyle.dp(context, 6f), 0, SoftGlassStyle.dp(context, 4f))
        }
        fun refreshScrimLabel() {
            scrimStatusTv.text = when (prefs.scrimPreset) {
                0 -> "Lớp đệm nền: Tự động theo hệ thống"
                1 -> "Lớp đệm nền: Kính khói tối (Smoked Dark)"
                2 -> "Lớp đệm nền: Xanh đêm (Midnight)"
                else -> "Lớp đệm nền: Trắng sương (Frost Light)"
            }
        }
        refreshScrimLabel()
        root.addView(scrimStatusTv)

        val scrimRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = SoftGlassStyle.dp(context, 10f) }
        }
        listOf(0 to "Tự động", 1 to "Khói tối", 2 to "Xanh đêm", 3 to "Sáng").forEach { (mode, label) ->
            scrimRow.addView(Button(this).apply {
                text = label
                textSize = 11.5f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener {
                    prefs.scrimPreset = mode
                    HapticHelper.tap(this, this@SettingsActivity, prefs)
                    refreshScrimLabel()
                }
            })
        }
        root.addView(scrimRow)

        root.addView(EditText(this).apply {
            hint = "Gõ thử tiếng Việt VNI / tiếng Anh & kiểm tra rung tại đây..."
            minLines = 2
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = SoftGlassStyle.dp(context, 4f)
                bottomMargin = SoftGlassStyle.dp(context, 14f)
            }
        })

        addSlider("Bán kính Blur nền (Android 12+)", 0, 80, prefs.blurRadius, "px") { prefs.blurRadius = it }
        addSlider("Độ che lớp đệm nền (tăng để đỡ phân tâm)", 30, 95, prefs.glassOpacity, "%") { prefs.glassOpacity = it }
        addSlider("Độ nổi phím bấm", 55, 100, prefs.keyOpacity, "%") { prefs.keyOpacity = it }
        addSlider("Kích cỡ nút bấm", 82, 122, prefs.keySizePct, "%") { prefs.keySizePct = it }
        addSlider("Độ nâng bàn phím (Đệm đáy)", 0, 72, prefs.bottomChinDp, "dp") { prefs.bottomChinDp = it }
        addSlider("Độ trễ trượt chọn đè phím", 40, 200, prefs.lpSlideDelayMs, "ms") { prefs.lpSlideDelayMs = it }
        addSlider("Thời lượng rung phím (thấp nhất 2ms)", 2, 40, prefs.hapticDurationMs, "ms", previewHaptic = true) { prefs.hapticDurationMs = it }
        addSlider("Cường độ rung xúc giác", 1, 255, prefs.hapticStrength, "", previewHaptic = true) { prefs.hapticStrength = it }

        addButton("Kiểm tra rung ngay") { HapticHelper.tap(root, this, prefs, force = true) }
        addToggle("Rung phản hồi xúc giác khi ấn", prefs.hapticEnabled) { prefs.hapticEnabled = it }
        addToggle("Rung độc lập (vẫn rung khi tắt xúc giác máy)", prefs.hapticBypassSystem) { prefs.hapticBypassSystem = it }
        addToggle("Nút Enter luôn xuống dòng", prefs.enterAlwaysNewline) { prefs.enterAlwaysNewline = it }
        addToggle("Tự động cập nhật kho Emoji mới (Real-time)", prefs.liveEmojiAutoSync) { prefs.liveEmojiAutoSync = it }
        addToggle("Chế độ Kính nổi đè nội dung (không hất app lên để rõ blur)", prefs.floatingGlassMode) { prefs.floatingGlassMode = it }
        addToggle("Ánh sáng tán xạ nội tại (đẹp cả trên nền trơn)", prefs.ambientLightMesh) { prefs.ambientLightMesh = it }
        addToggle("Hiệu ứng tán xạ viền Soft Glass (HyperOS 4)", prefs.softScatter) { prefs.softScatter = it }
        addToggle("Hiện hàng phím số cố định", prefs.numberRow) { prefs.numberRow = it }
        addToggle("Kiểu bỏ dấu mới (hòa, thúy)", prefs.modernTone) { prefs.modernTone = it }
        addToggle("Bỏ dấu tự do ở cuối từ", prefs.freeTone) { prefs.freeTone = it }
        addToggle("Tiên đoán song ngữ Việt & Anh", prefs.predictionEnabled) { prefs.predictionEnabled = it }
        addToggle("Gõ tắt (ko, dc, vn, tphcm...)", prefs.macrosEnabled) { prefs.macrosEnabled = it }

        setContentView(scroll)
    }
}
