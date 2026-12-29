package com.vniglass.keyboard

import android.content.Context
import java.text.Normalizer

object PredictionEngine {
    data class Suggestion(val text: String, val isMacro: Boolean, val isNextWord: Boolean)

    private const val PREF_USER_DICT = "n_keyboard_user_dict"
    private const val KEY_WORDS = "user_words"
    private const val KEY_BIGRAMS = "user_bigrams"
    private const val MAX_USER_WORDS = 300
    private const val MAX_USER_BIGRAMS = 200

    private var userLoaded = false
    private val userWordFreq = LinkedHashMap<String, Int>()
    private val userBigramFreq = LinkedHashMap<String, MutableMap<String, Int>>()

    private val viDict = listOf(
        "ai", "an toàn", "anh", "ánh sáng", "ăn", "ăn cơm", "ảnh", "áp dụng",
        "bài", "bài viết", "bạn", "bạn bè", "bản", "bản cập nhật", "bàn phím", "báo cáo",
        "bảo mật", "bắt đầu", "bây giờ", "bên", "bên cạnh", "biết", "bình thường", "bộ gõ",
        "bổ sung", "bước", "buổi sáng", "buổi tối", "cả", "cà phê", "các", "cách",
        "cải tiến", "cài đặt", "cảm giác", "cảm ơn", "cảm thấy", "cần", "cần thiết", "cập nhật",
        "câu", "chắc chắn", "chạm", "chào", "chào bạn", "chất lượng", "chạy", "chế độ",
        "chỉ", "chị", "chia sẻ", "chi tiết", "chỉnh", "chỉnh sửa", "chính xác", "cho",
        "chọn", "chốt", "chờ", "chủ yếu", "chúng ta", "chúng tôi", "chuẩn", "chưa",
        "chức năng", "chuyển", "có", "có thể", "còn", "công nghệ", "công ty", "công việc",
        "của", "cũng", "cùng", "cuối tuần", "cứu", "dành", "danh sách", "dễ",
        "dễ dàng", "dịch vụ", "dữ liệu", "dùng", "đã", "đang", "đánh giá", "đặc biệt",
        "đặt", "đầu", "đầu tiên", "đầy đủ", "đẹp", "để", "đến", "đều",
        "đi", "đi chơi", "đi làm", "địa chỉ", "điểm", "điện thoại", "điều", "điều chỉnh",
        "điều khoản", "định dạng", "đọc", "đóng", "đóng gói", "đồng bộ", "đồng ý", "độ mờ",
        "đối với", "đơn giản", "đúng", "đúng rồi", "được", "được rồi", "đường", "em",
        "gần", "gặp", "ghi", "ghi chú", "giá", "giải pháp", "giảm", "giao diện",
        "giờ", "giúp", "giữ", "gõ", "gõ nhanh", "gọn", "gửi", "hài lòng",
        "hạn chế", "hàng", "hãy", "hệ thống", "hiện", "hiện tại", "hiểu", "hiệu năng",
        "hiệu ứng", "hình", "hình ảnh", "hòa", "hòa bình", "hoặc", "hoàn thành", "hoạt động",
        "học", "hỏi", "hôm nay", "hôm qua", "hợp đồng", "hợp lý", "hỗ trợ", "hướng dẫn",
        "hữu ích", "ít", "kết nối", "kết quả", "khá", "khác", "khách hàng", "khả năng",
        "khi", "khi nào", "khó", "khóa", "khoảng", "khỏe", "không", "không có",
        "không sao", "kích cỡ", "kích thước", "kiểm tra", "kiểu", "kính", "kính mờ", "kỹ",
        "là", "lại", "làm", "làm việc", "lần", "lên", "liên hệ", "liên kết",
        "liên tục", "lịch", "lọc", "lỗi", "lớn", "lúc", "lúc nào", "luôn",
        "lựa chọn", "lưu", "lưu ý", "mà", "màn hình", "màu", "màu sắc", "máy",
        "mặc định", "mất", "mấy", "mình", "mọi", "mọi người", "mới", "mở",
        "một", "một chút", "mục", "mức", "muốn", "mượt", "mượt mà", "nào",
        "này", "năm", "nên", "nền", "nếu", "ngày", "ngày mai", "nghe",
        "nghĩ", "ngon", "ngủ", "ngủ ngon", "người", "người dùng", "nhà", "nhanh",
        "nhắn", "nhắn tin", "nhận", "nhập", "nhé", "nhẹ", "nhẹ nhàng", "nhiều",
        "nhớ", "nhỏ", "như", "như thế", "nhưng", "những", "nội dung", "nói",
        "nổi", "nút", "nút bấm", "nữa", "ổn", "ổn định", "ở", "phải",
        "phản hồi", "pháp lý", "phần", "phần mềm", "phát triển", "phép", "phiên bản", "phím",
        "phím cách", "phù hợp", "phương án", "pin", "qua", "quá", "quan trọng", "quản lý",
        "quay lại", "quen", "quy định", "quy trình", "ra", "rất", "riêng", "rõ",
        "rõ ràng", "rồi", "rung", "sáng", "sáng nay", "sao", "sau", "sẽ",
        "soạn", "số", "sử dụng", "sửa", "tác vụ", "tải", "tải về", "tại",
        "tạm", "tăng", "tắt", "tất cả", "tên", "thành công", "thay đổi", "thật",
        "thật sự", "thấy", "theo", "thêm", "thiết bị", "thiết kế", "thiết lập", "thích",
        "thích nghi", "thời gian", "thông báo", "thông tin", "thứ", "thử", "thực hiện", "thực tế",
        "thường", "thúy", "tiện", "tiện lợi", "tiếng", "tiếng Anh", "tiếng Việt", "tiên đoán",
        "tiếp", "tiếp theo", "tiết kiệm", "tìm", "tìm kiếm", "tin", "tin nhắn", "tính năng",
        "tinh tế", "toàn bộ", "toán", "tôi", "tối", "tối nay", "tối ưu", "tốt",
        "trả lời", "trải nghiệm", "trạng thái", "tránh", "trên", "trong", "trong suốt", "trước",
        "từ", "tự động", "tùy biến", "tùy chỉnh", "tuyệt vời", "ưu", "ưu điểm", "ưu tiên",
        "ứng dụng", "và", "vài", "vẫn", "vấn đề", "vào", "về", "về nhà",
        "vì", "vì sao", "việc", "viền", "viết", "Việt Nam", "với", "vừa",
        "vừa rồi", "vui lòng", "xem", "xử lý", "xin", "xin chào", "xin lỗi", "xong",
        "xong rồi", "xuống dòng", "xung đột", "ý tưởng", "yêu cầu"
    )

    private val viBigrams = mapOf(
        "xin" to listOf("chào", "lỗi", "phép"),
        "chào" to listOf("bạn", "anh", "chị"),
        "cảm" to listOf("ơn", "thấy", "giác"),
        "ơn" to listOf("bạn", "nhiều", "nhé"),
        "bạn" to listOf("đang", "có", "thử"),
        "mình" to listOf("đang", "muốn", "sẽ"),
        "tôi" to listOf("muốn", "thấy", "đang"),
        "không" to listOf("có", "biết", "cần"),
        "được" to listOf("rồi", "không", "nhé"),
        "hôm" to listOf("nay", "qua", "kia"),
        "ngày" to listOf("mai", "hôm nay", "kia"),
        "bây" to listOf("giờ", "lâu", "nhiêu"),
        "tiếng" to listOf("Việt", "Anh", "nói"),
        "bàn" to listOf("phím", "luận", "giao"),
        "phím" to listOf("cách", "bấm", "số"),
        "giao" to listOf("diện", "hàng", "tiếp"),
        "ứng" to listOf("dụng", "phó", "cử"),
        "điện" to listOf("thoại", "tử", "năng"),
        "kính" to listOf("mờ", "nổi", "trong"),
        "rất" to listOf("mượt", "đẹp", "tốt"),
        "đang" to listOf("làm", "gõ", "chạy"),
        "cài" to listOf("đặt", "đè", "lại"),
        "cập" to listOf("nhật", "nhập", "bến"),
        "tối" to listOf("ưu", "nay", "đa"),
        "ưu" to listOf("tiên", "điểm", "đãi"),
        "hệ" to listOf("thống", "quả", "số"),
        "xung" to listOf("đột", "quanh", "nhịp"),
        "phản" to listOf("hồi", "ánh", "biện"),
        "tìm" to listOf("kiếm", "hiểu", "thấy"),
        "kiểm" to listOf("tra", "soát", "định"),
        "tiên" to listOf("đoán", "tiến", "phong"),
        "tiết" to listOf("kiệm", "lộ", "mục"),
        "hiệu" to listOf("ứng", "năng", "quả"),
        "hợp" to listOf("đồng", "lý", "tác"),
        "quy" to listOf("định", "trình", "chuẩn"),
        "pháp" to listOf("lý", "luật", "chế"),
        "vui" to listOf("lòng", "vẻ", "mừng"),
        "tự" to listOf("động", "thích nghi", "nhiên"),
        "thích" to listOf("nghi", "hợp", "thú"),
        "làm" to listOf("việc", "được", "gì"),
        "đi" to listOf("làm", "chơi", "ăn"),
        "về" to listOf("nhà", "việc", "sau"),
        "chốt" to listOf("luôn", "nhé", "phương án"),
        "mọi" to listOf("người", "thứ", "lúc"),
        "chúng" to listOf("tôi", "ta", "nó"),
        "bỏ" to listOf("dấu", "qua", "đi"),
        "xuống" to listOf("dòng", "dưới", "mức")
    )

    private val enDict = listOf(
        "about", "above", "accept", "access", "account", "action", "active", "actually",
        "added", "address", "adjust", "after", "again", "against", "agree", "ahead",
        "almost", "alone", "along", "already", "also", "always", "amazing", "amount",
        "android", "another", "answer", "anyone", "anything", "anyway", "anywhere", "app",
        "appear", "apple", "application", "apply", "appreciate", "around", "arrive", "article",
        "ask", "asking", "assistant", "attach", "audio", "auto", "available", "awesome",
        "back", "background", "balance", "based", "basic", "battery", "beautiful", "because",
        "become", "before", "begin", "behind", "believe", "below", "best", "better",
        "between", "beyond", "black", "block", "blue", "blur", "border", "both",
        "bottom", "break", "bright", "bring", "brother", "browser", "budget", "build",
        "building", "business", "busy", "button", "buttons", "buying", "calendar", "call",
        "calling", "camera", "cancel", "cannot", "card", "care", "case", "center",
        "certain", "change", "changed", "changes", "charge", "chat", "check", "checking",
        "choice", "choose", "chrome", "city", "class", "clean", "clear", "click",
        "client", "close", "cloud", "code", "coding", "coffee", "color", "colors",
        "come", "coming", "comment", "common", "company", "compare", "complete", "computer",
        "confirm", "connect", "contact", "content", "continue", "contrast", "control", "cool",
        "copy", "correct", "cost", "could", "count", "country", "couple", "course",
        "cover", "create", "created", "credit", "current", "custom", "customer", "daily",
        "dark", "data", "date", "deal", "debug", "decide", "default", "delay",
        "delete", "deliver", "delivery", "deploy", "design", "desktop", "detail", "details",
        "device", "different", "dinner", "direct", "disable", "display", "document", "does",
        "doing", "done", "dont", "double", "down", "download", "draft", "drive",
        "drop", "during", "each", "early", "easier", "easily", "easy", "edit",
        "editing", "effect", "either", "email", "emoji", "enable", "enabled", "end",
        "energy", "engine", "english", "enjoy", "enough", "enter", "entire", "error",
        "especially", "even", "evening", "event", "ever", "every", "everyone", "everything",
        "exact", "exactly", "example", "excellent", "excited", "expect", "experience", "export",
        "extra", "face", "fact", "failed", "family", "fast", "faster", "favorite",
        "feature", "features", "feedback", "feel", "feeling", "feels", "file", "files",
        "filter", "final", "finally", "find", "fine", "finish", "finished", "first",
        "fixed", "fixing", "flash", "focus", "folder", "follow", "font", "food",
        "forget", "format", "forward", "found", "frame", "free", "friday", "friend",
        "friends", "from", "front", "full", "function", "funny", "future", "game",
        "gemini", "general", "getting", "github", "give", "given", "glad", "glass",
        "global", "gmail", "going", "good", "google", "great", "green", "group",
        "guess", "guide", "hand", "handle", "happen", "happened", "happy", "haptic",
        "hard", "have", "having", "head", "health", "hear", "heard", "heart",
        "heavy", "height", "hello", "help", "helpful", "here", "high", "higher",
        "history", "hold", "home", "hope", "hotel", "hour", "hours", "house",
        "however", "huge", "human", "icon", "icons", "idea", "ideas", "image",
        "images", "immediately", "important", "improve", "include", "index", "info", "information",
        "input", "inside", "install", "instead", "interface", "internet", "into", "iphone",
        "issue", "issues", "item", "items", "join", "just", "keep", "keeping",
        "keyboard", "keys", "kind", "know", "knowing", "known", "language", "large",
        "last", "late", "later", "latest", "launch", "layer", "layout", "learn",
        "least", "leave", "left", "less", "letter", "level", "life", "light",
        "like", "likely", "line", "link", "list", "listen", "little", "live",
        "load", "loading", "local", "location", "lock", "login", "long", "longer",
        "look", "looking", "looks", "love", "lower", "lunch", "made", "mail",
        "main", "make", "making", "manage", "many", "market", "match", "matter",
        "maybe", "mean", "means", "media", "meet", "meeting", "member", "memory",
        "menu", "message", "messages", "method", "middle", "might", "mind", "minute",
        "minutes", "miss", "missing", "mobile", "mode", "model", "modern", "moment",
        "monday", "money", "month", "more", "morning", "most", "motor", "move",
        "moving", "much", "music", "must", "name", "native", "near", "need",
        "needed", "needs", "network", "never", "news", "next", "nice", "night",
        "normal", "note", "notes", "nothing", "notice", "notification", "number", "object",
        "office", "often", "okay", "once", "online", "only", "opacity", "open",
        "opening", "option", "options", "order", "original", "other", "others", "outside",
        "over", "page", "panel", "paper", "part", "party", "pass", "password",
        "paste", "path", "payment", "people", "percent", "perfect", "performance", "permission",
        "person", "personal", "phone", "photo", "photos", "pick", "picture", "place",
        "plan", "planning", "play", "please", "plus", "point", "popup", "position",
        "possible", "post", "power", "prefer", "prepare", "present", "press", "pretty",
        "preview", "previous", "price", "print", "private", "probably", "problem", "process",
        "product", "profile", "program", "progress", "project", "prompt", "public", "pull",
        "push", "quality", "question", "quick", "quickly", "quiet", "quite", "radius",
        "range", "rate", "rather", "reach", "read", "reading", "ready", "real",
        "really", "reason", "receive", "recent", "recommend", "record", "reduce", "refresh",
        "release", "remember", "remove", "render", "reply", "report", "request", "require",
        "reset", "response", "result", "return", "review", "right", "running", "same",
        "save", "saved", "screen", "scroll", "search", "second", "section", "security",
        "select", "send", "sending", "service", "setting", "settings", "shadow", "share",
        "short", "should", "show", "simple", "since", "single", "size", "sleep",
        "slide", "small", "smart", "smooth", "social", "software", "solid", "solution",
        "some", "someone", "something", "sometimes", "soon", "sorry", "sound", "source",
        "space", "special", "speed", "start", "state", "status", "stay", "still",
        "stop", "storage", "store", "story", "strong", "style", "submit", "success",
        "suggest", "summary", "sunday", "support", "sure", "switch", "system", "table",
        "take", "talk", "target", "task", "team", "text", "thank", "thanks",
        "that", "their", "them", "theme", "then", "there", "these", "they",
        "thing", "things", "think", "this", "those", "though", "thought", "three",
        "through", "thursday", "time", "title", "today", "together", "tomorrow", "tonight",
        "touch", "track", "transfer", "try", "trying", "tuesday", "turn", "type",
        "typing", "under", "understand", "until", "update", "updated", "upgrade", "upload",
        "usage", "used", "useful", "user", "using", "usually", "value", "version",
        "very", "video", "view", "visible", "visit", "visual", "voice", "wait",
        "waiting", "walk", "want", "wanted", "warm", "watch", "water", "weather",
        "website", "wednesday", "week", "weekend", "weight", "welcome", "well", "went",
        "were", "what", "whatever", "when", "where", "whether", "which", "while",
        "white", "whole", "whose", "width", "will", "window", "with", "within",
        "without", "wonder", "word", "words", "work", "worked", "workflow", "working",
        "works", "world", "worry", "worth", "would", "write", "writing", "wrong",
        "wrote", "xiaomi", "yeah", "year", "years", "yellow", "yesterday", "young",
        "your", "yourself", "youtube"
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
        "im" to listOf("good", "ready", "coming"),
        "let" to listOf("me", "us", "you"),
        "let's" to listOf("go", "do", "check"),
        "looking" to listOf("good", "great", "forward"),
        "please" to listOf("check", "send", "let"),
        "can" to listOf("you", "we", "do"),
        "could" to listOf("you", "we", "be"),
        "would" to listOf("you", "like", "be"),
        "this" to listOf("looks", "is", "works"),
        "that" to listOf("looks", "is", "sounds"),
        "very" to listOf("smooth", "clean", "nice"),
        "do" to listOf("you", "not", "it"),
        "have" to listOf("a", "you", "to"),
        "want" to listOf("to", "this", "more"),
        "need" to listOf("to", "help", "more")
    )

    // Pre-computed accent-stripped Vietnamese index for fast, zero-lag lookup
    private val viStripped: List<Pair<String, String>> by lazy {
        viDict.map { it to stripAccents(it) }
    }

    private fun stripAccents(input: String): String {
        val norm = Normalizer.normalize(input, Normalizer.Form.NFD)
        return norm.replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
            .lowercase()
    }

    fun ensureLoaded(context: Context) {
        if (userLoaded) return
        userLoaded = true
        try {
            val sp = context.applicationContext.getSharedPreferences(PREF_USER_DICT, Context.MODE_PRIVATE)
            val rawW = sp.getString(KEY_WORDS, "").orEmpty()
            if (rawW.isNotEmpty()) {
                rawW.split("|").forEach { entry ->
                    val idx = entry.lastIndexOf(':')
                    if (idx > 0) {
                        val w = entry.substring(0, idx)
                        val c = entry.substring(idx + 1).toIntOrNull() ?: 1
                        userWordFreq[w] = c
                    }
                }
            }
            val rawB = sp.getString(KEY_BIGRAMS, "").orEmpty()
            if (rawB.isNotEmpty()) {
                rawB.split("|").forEach { entry ->
                    val parts = entry.split(">")
                    if (parts.size == 2) {
                        val prev = parts[0]
                        val idx = parts[1].lastIndexOf(':')
                        if (idx > 0) {
                            val next = parts[1].substring(0, idx)
                            val c = parts[1].substring(idx + 1).toIntOrNull() ?: 1
                            userBigramFreq.getOrPut(prev) { LinkedHashMap() }[next] = c
                        }
                    }
                }
            }
        } catch (_: Throwable) {
        }
    }

    fun learn(context: Context, word: String, previousWord: String = "") {
        val clean = word.trim()
        if (clean.length < 2 || clean.length > 28 || clean.any { it.isDigit() || it == '|' || it == ':' || it == '>' }) return
        ensureLoaded(context)
        val key = clean.lowercase()
        userWordFreq[key] = (userWordFreq[key] ?: 0) + 1
        if (userWordFreq.size > MAX_USER_WORDS) {
            val oldest = userWordFreq.entries.minByOrNull { it.value }?.key
            if (oldest != null) userWordFreq.remove(oldest)
        }

        val prev = previousWord.trim().lowercase()
        if (prev.length >= 2 && prev.length <= 24 && prev != key && !prev.any { it == '|' || it == ':' || it == '>' }) {
            val map = userBigramFreq.getOrPut(prev) { LinkedHashMap() }
            map[key] = (map[key] ?: 0) + 1
            if (userBigramFreq.size > MAX_USER_BIGRAMS) {
                userBigramFreq.remove(userBigramFreq.keys.first())
            }
        }

        try {
            val sp = context.applicationContext.getSharedPreferences(PREF_USER_DICT, Context.MODE_PRIVATE)
            val wStr = userWordFreq.entries.joinToString("|") { "${it.key}:${it.value}" }
            val bStr = userBigramFreq.entries.flatMap { (p, m) ->
                m.entries.map { (n, c) -> "$p>$n:$c" }
            }.take(MAX_USER_BIGRAMS).joinToString("|")
            sp.edit().putString(KEY_WORDS, wStr).putString(KEY_BIGRAMS, bStr).apply()
        } catch (_: Throwable) {
        }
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

        val primaryBigrams = if (isVietnamese) viBigrams else enBigrams
        val secondaryBigrams = if (isVietnamese) enBigrams else viBigrams

        if (currentWord.isNotEmpty()) {
            val lw = currentWord.lowercase()
            val plain = stripAccents(currentWord)
            val cap = currentWord[0].isUpperCase()
            fun fmt(w: String) = if (cap) w.replaceFirstChar { it.uppercaseChar() } else w

            // 1. Macro expansion (e.g. ko -> không, dc -> được)
            if (isVietnamese && macrosEnabled) {
                VniEngine.expandMacro(currentWord)?.let { addUnique(it, true, false) }
            }

            // 2. Personal learned vocabulary (ranked by user frequency)
            if (userWordFreq.isNotEmpty() && out.size < 3) {
                userWordFreq.entries
                    .filter { (w, _) ->
                        w != lw && (w.startsWith(lw) || (isVietnamese && stripAccents(w).startsWith(plain)))
                    }
                    .sortedByDescending { it.value }
                    .forEach { (w, _) -> addUnique(fmt(w), false, false) }
            }

            if (isVietnamese) {
                // 3a. Exact accent-stripped Vietnamese match FIRST (e.g. "uu" -> "ưu", "duoc" -> "được", "khong" -> "không")
                if (out.size < 3) {
                    for ((word, stripped) in viStripped) {
                        if (out.size >= 3) break
                        if (stripped == plain && word.lowercase() != lw) {
                            addUnique(fmt(word), false, false)
                        }
                    }
                }
                // 3b. Exact prefix match with accents
                if (out.size < 3) {
                    for ((word, _) in viStripped) {
                        if (out.size >= 3) break
                        if (word.lowercase().startsWith(lw) && word.lowercase() != lw) {
                            addUnique(fmt(word), false, false)
                        }
                    }
                }
                // 3c. Accent-stripped prefix match (e.g. "toiu" -> "tối ưu", "banp" -> "bàn phím")
                if (out.size < 3) {
                    for ((word, stripped) in viStripped) {
                        if (out.size >= 3) break
                        if (stripped.startsWith(plain) && word.lowercase() != lw) {
                            addUnique(fmt(word), false, false)
                        }
                    }
                }
                // 3d. Bilingual English fallback
                if (out.size < 3) {
                    for (w in enDict) {
                        if (out.size >= 3) break
                        if (w.startsWith(lw) && w != lw) {
                            addUnique(fmt(w), false, false)
                        }
                    }
                }
            } else {
                // English mode: primary English prefix, then Vietnamese fallback
                for (w in enDict) {
                    if (out.size >= 3) break
                    if (w.startsWith(lw) && w != lw) {
                        addUnique(fmt(w), false, false)
                    }
                }
                if (out.size < 3) {
                    for ((word, stripped) in viStripped) {
                        if (out.size >= 3) break
                        if (stripped.startsWith(plain) && word.lowercase() != lw) {
                            addUnique(fmt(word), false, false)
                        }
                    }
                }
            }
        } else if (previousWord.isNotEmpty()) {
            val prevKey = previousWord.lowercase()
            // 1. Personal learned next-word bigrams first
            userBigramFreq[prevKey]?.entries
                ?.sortedByDescending { it.value }
                ?.forEach { (next, _) -> addUnique(next, false, true) }
            // 2. Built-in primary language bigrams
            if (out.size < 3) {
                primaryBigrams[prevKey]?.forEach { next -> addUnique(next, false, true) }
            }
            // 3. Built-in secondary language bigrams
            if (out.size < 3) {
                secondaryBigrams[prevKey]?.forEach { next -> addUnique(next, false, true) }
            }
        }
        return out
    }
}
