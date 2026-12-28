package com.vniglass.keyboard

import java.text.Normalizer

object PredictionEngine {
    data class Suggestion(val text: String, val isMacro: Boolean, val isNextWord: Boolean)

    private val viDict = listOf(
        "anh", "ăn cơm", "bạn", "bàn phím", "bây giờ", "bình thường", "biết", "bộ gõ",
        "cà phê", "cài đặt", "cảm ơn", "cảm thấy", "chào", "chào bạn", "chắc chắn", "chị",
        "chốt", "chưa", "có thể", "công việc", "của", "cùng", "cuối tuần", "dễ dàng",
        "đang", "đẹp", "đến", "đi làm", "điện thoại", "đóng gói", "đúng rồi", "được",
        "được rồi", "giao diện", "giúp", "gõ nhanh", "gửi", "hài lòng", "hiện tại",
        "hòa bình", "hôm nay", "hôm qua", "hợp lý", "kết quả", "khi nào", "không",
        "không sao", "kích cỡ", "kính mờ", "làm việc", "lúc nào", "màn hình", "mình",
        "mọi người", "muốn", "mượt mà", "này", "ngày mai", "ngon", "ngủ ngon", "người",
        "nhanh", "nhắn tin", "nhẹ nhàng", "nhiều", "như thế", "nhưng", "nút bấm",
        "phần mềm", "rất", "rồi", "sáng nay", "sẽ", "tải về", "tất cả", "thành công",
        "thật sự", "thêm", "thời gian", "thử", "thúy", "tiện lợi", "tiếng Anh",
        "tiếng Việt", "tiên đoán", "tìm kiếm", "tin nhắn", "tinh tế", "toán", "tối nay",
        "tốt", "trải nghiệm", "trong suốt", "tuyệt vời", "ứng dụng", "vẫn", "về nhà",
        "vì sao", "Việt Nam", "với", "vừa rồi", "xem", "xin chào", "xin lỗi", "xong rồi"
    )

    private val viBigrams = mapOf(
        "xin" to listOf("chào", "lỗi", "phép"),
        "chào" to listOf("bạn", "anh", "chị"),
        "cảm" to listOf("ơn", "thấy", "giác"),
        "ơn" to listOf("bạn", "nhiều", "nhé"),
        "bạn" to listOf("đang", "có", "khỏe"),
        "mình" to listOf("đang", "muốn", "sẽ"),
        "không" to listOf("có", "biết", "sao"),
        "được" to listOf("rồi", "chứ", "không"),
        "hôm" to listOf("nay", "qua", "kia"),
        "ngày" to listOf("mai", "hôm nay", "kia"),
        "tiếng" to listOf("Việt", "Anh", "nói"),
        "bàn" to listOf("phím", "làm việc", "chuyện"),
        "giao" to listOf("diện", "hàng", "tiếp"),
        "ứng" to listOf("dụng", "phó", "cử"),
        "điện" to listOf("thoại", "tử", "năng"),
        "kính" to listOf("mờ", "trong", "sáng"),
        "rất" to listOf("mượt", "đẹp", "tốt"),
        "đang" to listOf("làm", "gõ", "xem"),
        "cài" to listOf("đặt", "thêm", "lại"),
        "làm" to listOf("việc", "được", "gì"),
        "đi" to listOf("làm", "chơi", "ăn"),
        "về" to listOf("nhà", "việc", "sau"),
        "chốt" to listOf("luôn", "nhé", "phương án")
    )

    private val enDict = listOf(
        "about", "after", "again", "almost", "always", "android", "application", "around",
        "awesome", "because", "before", "better", "between", "blur", "build", "building",
        "button", "calendar", "can", "change", "check", "clean", "coffee", "coming",
        "complete", "could", "create", "custom", "dark", "default", "design", "device",
        "different", "done", "download", "easy", "english", "evening", "everything",
        "example", "fast", "feature", "feeling", "finish", "friday", "getting", "glass",
        "going", "good", "great", "happy", "have", "hello", "help", "here", "interface",
        "iphone", "just", "keyboard", "know", "language", "later", "layout", "light",
        "like", "looking", "make", "meeting", "message", "mobile", "modern", "morning",
        "need", "next", "nice", "night", "now", "okay", "opacity", "option", "perfect",
        "please", "prediction", "project", "quick", "ready", "really", "right", "schedule",
        "screen", "search", "send", "settings", "should", "simple", "size", "smooth",
        "soon", "sounds", "space", "subtle", "suggestion", "sure", "system", "thanks",
        "thank", "that", "theme", "there", "think", "this", "today", "tomorrow", "typing",
        "update", "using", "very", "vietnamese", "want", "weekend", "welcome", "what",
        "when", "where", "with", "work", "working", "would", "yeah", "yes", "your"
    )

    private val enBigrams = mapOf(
        "good" to listOf("morning", "night", "idea"),
        "how" to listOf("are", "about", "much"),
        "are" to listOf("you", "we", "they"),
        "thank" to listOf("you", "goodness", "everyone"),
        "thanks" to listOf("so much", "a lot", "for"),
        "sounds" to listOf("good", "great", "like"),
        "see" to listOf("you", "what", "if"),
        "you" to listOf("later", "soon", "are"),
        "i" to listOf("am", "will", "think"),
        "let's" to listOf("go", "do", "check"),
        "looking" to listOf("good", "great", "forward"),
        "please" to listOf("check", "send", "let"),
        "can" to listOf("you", "we", "do"),
        "this" to listOf("looks", "is", "works"),
        "very" to listOf("smooth", "clean", "subtle")
    )

    private fun stripAccents(input: String): String {
        val norm = Normalizer.normalize(input, Normalizer.Form.NFD)
        return norm.replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .lowercase()
    }

    fun suggest(
        currentWord: String,
        previousWord: String,
        isVietnamese: Boolean,
        macrosEnabled: Boolean
    ): List<Suggestion> {
        val out = mutableListOf<Suggestion>()
        val seen = HashSet<String>()

        fun addUnique(text: String, isMacro: Boolean, isNextWord: Boolean) {
            val k = text.lowercase()
            if (seen.add(k) && out.size < 3) {
                out.add(Suggestion(text, isMacro, isNextWord))
            }
        }

        val dict = if (isVietnamese) viDict else enDict
        val bigrams = if (isVietnamese) viBigrams else enBigrams

        if (currentWord.isNotEmpty()) {
            val lw = currentWord.lowercase()
            val cap = currentWord[0].isUpperCase()
            fun fmt(w: String) = if (cap) w.replaceFirstChar { it.uppercaseChar() } else w

            if (isVietnamese && macrosEnabled) {
                VniEngine.expandMacro(currentWord)?.let { addUnique(it, true, false) }
            }
            for (w in dict) {
                if (out.size >= 3) break
                if (w.lowercase().startsWith(lw) && w.lowercase() != lw) {
                    addUnique(fmt(w), false, false)
                }
            }
            if (isVietnamese && out.size < 3) {
                val plain = stripAccents(currentWord)
                for (w in dict) {
                    if (out.size >= 3) break
                    if (stripAccents(w).startsWith(plain) && w.lowercase() != lw) {
                        addUnique(fmt(w), false, false)
                    }
                }
            }
        } else if (previousWord.isNotEmpty()) {
            bigrams[previousWord.lowercase()]?.forEach { next ->
                addUnique(next, false, true)
            }
        }
        return out
    }
}
