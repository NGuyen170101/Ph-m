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
        "really", "realtime", "reason", "receive", "recent", "record", "refresh", "release",
        "remember", "remove", "render", "repair", "repeat", "replace", "reply", "report",
        "request", "require", "reset", "resize", "response", "rest", "result", "results",
        "return", "review", "right", "room", "round", "running", "safe", "said",
        "same", "sample", "saturday", "save", "saved", "saving", "saying", "scale",
        "schedule", "school", "screen", "screenshot", "scroll", "search", "second", "section",
        "security", "seeing", "seem", "seems", "select", "selected", "selection", "send",
        "sending", "sense", "sent", "separate", "server", "service", "session", "setting",
        "settings", "setup", "several", "shadow", "share", "sheet", "shift", "short",
        "should", "show", "showing", "shown", "side", "sign", "signal", "simple",
        "since", "single", "site", "size", "sleep", "slide", "slider", "slightly",
        "slow", "small", "smaller", "smart", "smooth", "smoother", "soft", "software",
        "solid", "solution", "some", "someone", "something", "sometimes", "soon", "sorry",
        "sort", "sound", "sounds", "source", "space", "spacebar", "speak", "special",
        "specific", "speed", "spend", "split", "start", "started", "starting", "state",
        "status", "stay", "step", "still", "stop", "store", "story", "strength",
        "strip", "strong", "style", "submit", "subtle", "success", "such", "suddenly",
        "suggest", "suggestion", "suggestions", "summary", "sunday", "super", "support", "sure",
        "surface", "swipe", "switch", "symbol", "sync", "system", "table", "take",
        "taking", "talk", "talking", "target", "task", "team", "tech", "tell",
        "template", "test", "testing", "text", "than", "thank", "thanks", "that",
        "their", "them", "theme", "then", "there", "these", "they", "thing",
        "things", "think", "thinking", "third", "this", "those", "though", "thought",
        "three", "through", "thursday", "time", "times", "title", "today", "together",
        "toggle", "told", "tomorrow", "tone", "tonight", "tool", "toolbar", "tools",
        "total", "touch", "track", "transfer", "transparent", "travel", "tried", "trigger",
        "trip", "trouble", "true", "trust", "trying", "tuesday", "turn", "type",
        "typing", "under", "understand", "undo", "unit", "until", "update", "updated",
        "upload", "uploaded", "used", "useful", "user", "users", "using", "usually",
        "value", "version", "very", "vibrate", "vibration", "video", "vietnam", "vietnamese",
        "view", "visible", "visit", "visual", "voice", "wait", "waiting", "walk",
        "want", "wanted", "warm", "watch", "water", "weather", "website", "wednesday",
        "week", "weekend", "weight", "welcome", "well", "went", "were", "what",
        "whatever", "when", "where", "whether", "which", "while", "white", "whole",
        "whose", "width", "will", "window", "with", "within", "without", "wonder",
        "word", "words", "work", "worked", "workflow", "working", "works", "world",
        "worry", "worth", "would", "write", "writing", "wrong", "wrote", "xiaomi",
        "yeah", "year", "years", "yellow", "yesterday", "young", "your", "yourself", "youtube"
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

        val primaryDict = if (isVietnamese) viDict else enDict
        val secondaryDict = if (isVietnamese) enDict else viDict
        val primaryBigrams = if (isVietnamese) viBigrams else enBigrams
        val secondaryBigrams = if (isVietnamese) enBigrams else viBigrams

        if (currentWord.isNotEmpty()) {
            val lw = currentWord.lowercase()
            val cap = currentWord[0].isUpperCase()
            fun fmt(w: String) = if (cap) w.replaceFirstChar { it.uppercaseChar() } else w

            if (isVietnamese && macrosEnabled) {
                VniEngine.expandMacro(currentWord)?.let { addUnique(it, true, false) }
            }
            // 1. Primary language exact prefix match
            for (w in primaryDict) {
                if (out.size >= 3) break
                if (w.lowercase().startsWith(lw) && w.lowercase() != lw) {
                    addUnique(fmt(w), false, false)
                }
            }
            // 2. Vietnamese accent-insensitive prefix match
            if (isVietnamese && out.size < 3) {
                val plain = stripAccents(currentWord)
                for (w in viDict) {
                    if (out.size >= 3) break
                    if (stripAccents(w).startsWith(plain) && w.lowercase() != lw) {
                        addUnique(fmt(w), false, false)
                    }
                }
            }
            // 3. Bilingual fallback (English predictions work even while in Vietnamese mode!)
            if (out.size < 3) {
                for (w in secondaryDict) {
                    if (out.size >= 3) break
                    if (w.lowercase().startsWith(lw) && w.lowercase() != lw) {
                        addUnique(fmt(w), false, false)
                    }
                }
            }
        } else if (previousWord.isNotEmpty()) {
            val prevKey = previousWord.lowercase()
            primaryBigrams[prevKey]?.forEach { next -> addUnique(next, false, true) }
            if (out.size < 3) {
                secondaryBigrams[prevKey]?.forEach { next -> addUnique(next, false, true) }
            }
        }
        return out
    }
}
