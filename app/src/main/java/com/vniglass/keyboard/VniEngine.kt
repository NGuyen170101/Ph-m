package com.vniglass.keyboard

object VniEngine {
    private data class VowelInfo(val base: Char, val tone: Int, val isUpper: Boolean)

    private val baseVowels: Map<Char, CharArray> = mapOf(
        'a' to charArrayOf('a', 'á', 'à', 'ả', 'ã', 'ạ'),
        'ă' to charArrayOf('ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ'),
        'â' to charArrayOf('â', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ'),
        'e' to charArrayOf('e', 'é', 'è', 'ẻ', 'ẽ', 'ẹ'),
        'ê' to charArrayOf('ê', 'ế', 'ề', 'ể', 'ễ', 'ệ'),
        'i' to charArrayOf('i', 'í', 'ì', 'ỉ', 'ĩ', 'ị'),
        'o' to charArrayOf('o', 'ó', 'ò', 'ỏ', 'õ', 'ọ'),
        'ô' to charArrayOf('ô', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ'),
        'ơ' to charArrayOf('ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ'),
        'u' to charArrayOf('u', 'ú', 'ù', 'ủ', 'ũ', 'ụ'),
        'ư' to charArrayOf('ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự'),
        'y' to charArrayOf('y', 'ý', 'ỳ', 'ỷ', 'ỹ', 'ỵ')
    )

    private val charMap: Map<Char, VowelInfo> = buildMap {
        baseVowels.forEach { (base, arr) ->
            arr.forEachIndexed { tone, ch ->
                put(ch, VowelInfo(base, tone, false))
                put(ch.uppercaseChar(), VowelInfo(base, tone, true))
            }
        }
    }

    val defaultMacros: MutableMap<String, String> = mutableMapOf(
        "ko" to "không",
        "dc" to "được",
        "vn" to "Việt Nam",
        "ng" to "người",
        "bt" to "bình thường",
        "tphcm" to "TP. Hồ Chí Minh"
    )

    private fun makeVowel(base: Char, tone: Int, isUpper: Boolean): Char {
        val ch = baseVowels[base]?.getOrNull(tone) ?: base
        return if (isUpper) ch.uppercaseChar() else ch
    }

    private fun isVowel(ch: Char): Boolean = charMap.containsKey(ch)

    private fun stripTone(chars: CharArray): Pair<CharArray, Int> {
        var existingTone = 0
        val out = CharArray(chars.size) { i ->
            val info = charMap[chars[i]]
            if (info == null) chars[i]
            else {
                if (info.tone != 0) existingTone = info.tone
                makeVowel(info.base, 0, info.isUpper)
            }
        }
        return out to existingTone
    }

    private fun findToneIndex(chars: CharArray, modernTone: Boolean): Int {
        val lower = CharArray(chars.size) { chars[it].lowercaseChar() }
        val vowelIndices = mutableListOf<Int>()
        for (i in chars.indices) {
            if (!isVowel(chars[i])) continue
            val b = charMap[chars[i]]!!.base
            if (i == 1 && lower[0] == 'q' && b == 'u' && i + 1 < chars.size && isVowel(chars[i + 1])) continue
            if (i == 1 && lower[0] == 'g' && b == 'i' && i + 1 < chars.size && isVowel(chars[i + 1])) continue
            vowelIndices.add(i)
        }
        if (vowelIndices.isEmpty()) return -1
        if (vowelIndices.size == 1) return vowelIndices[0]

        // Prefer modified vowels: ơ in ươ, ê in iê/yê, ô in uô, ư in ưu, etc.
        val modified = vowelIndices.filter { idx ->
            val b = charMap[chars[idx]]!!.base
            b == 'ê' || b == 'ơ' || b == 'â' || b == 'ô' || b == 'ă' || b == 'ư'
        }
        if (modified.isNotEmpty()) {
            val oHorn = modified.firstOrNull { charMap[chars[it]]!!.base == 'ơ' }
            if (oHorn != null) return oHorn
            val circumflex = modified.firstOrNull {
                val b = charMap[chars[it]]!!.base
                b == 'ê' || b == 'ô' || b == 'â' || b == 'ă'
            }
            if (circumflex != null) return circumflex
            return modified.first()
        }

        // Prioritize middle vowel in 3-vowel clusters (oai, uai, ieu, yeu, uoi, uay, uya...)
        if (vowelIndices.size >= 3) return vowelIndices[1]

        // 2 vowels with trailing consonant -> tone goes on the middle (2nd) vowel (toán, hoàn, tuần)
        val hasCoda = vowelIndices.last() < chars.size - 1
        if (hasCoda) return vowelIndices[1]

        // 2 vowels open syllable: oa, oe, uy -> modernTone places tone on 2nd vowel (hòa, khỏe, thúy)
        val pair = "${charMap[chars[vowelIndices[0]]]!!.base}${charMap[chars[vowelIndices[1]]]!!.base}"
        if (pair == "oa" || pair == "oe" || pair == "uy") {
            return if (modernTone) vowelIndices[1] else vowelIndices[0]
        }
        return vowelIndices[0]
    }

    private fun applyTone(chars: CharArray, tone: Int, modernTone: Boolean): CharArray {
        val (stripped, _) = stripTone(chars)
        if (tone == 0) return stripped
        val idx = findToneIndex(stripped, modernTone)
        if (idx == -1) return stripped
        val info = charMap[stripped[idx]]!!
        stripped[idx] = makeVowel(info.base, tone, info.isUpper)
        return stripped
    }

    fun processKey(word: String, key: Char, modernTone: Boolean, freeTone: Boolean): String {
        if (key !in '0'..'9') {
            val next = (word + key).toCharArray()
            if (freeTone) {
                val (stripped, existingTone) = stripTone(next)
                if (existingTone != 0) {
                    return String(applyTone(stripped, existingTone, modernTone))
                }
            }
            return String(next)
        }

        if (word.isEmpty() || word.all { it.isDigit() }) {
            return word + key
        }

        val chars = word.toCharArray()

        // 1..5: Tone marks
        if (key in '1'..'5') {
            val tone = key - '0'
            val (stripped, existingTone) = stripTone(chars)
            val idx = findToneIndex(stripped, modernTone)
            if (idx == -1) return word + key
            if (existingTone == tone) return String(stripped) + key
            return String(applyTone(stripped, tone, modernTone))
        }

        // 0: Remove tone or diacritics
        if (key == '0') {
            val (stripped, existingTone) = stripTone(chars)
            if (existingTone != 0) return String(stripped)
            var changed = false
            val plainMap = mapOf('ă' to 'a', 'â' to 'a', 'ê' to 'e', 'ô' to 'o', 'ơ' to 'o', 'ư' to 'u')
            val cleaned = CharArray(chars.size) { i ->
                val c = chars[i]
                when {
                    c == 'đ' -> { changed = true; 'd' }
                    c == 'Đ' -> { changed = true; 'D' }
                    else -> {
                        val info = charMap[c]
                        val mapped = if (info != null) plainMap[info.base] else null
                        if (info != null && mapped != null) {
                            changed = true
                            makeVowel(mapped, 0, info.isUpper)
                        } else c
                    }
                }
            }
            return if (changed) String(cleaned) else word + '0'
        }

        // 9: d -> đ
        if (key == '9') {
            for (i in chars.indices.reversed()) {
                if (!freeTone && i < chars.lastIndex) break
                if (chars[i] == 'd' || chars[i] == 'D') {
                    chars[i] = if (chars[i] == 'D') 'Đ' else 'đ'
                    return String(chars)
                }
                if (chars[i] == 'đ' || chars[i] == 'Đ') {
                    chars[i] = if (chars[i] == 'Đ') 'D' else 'd'
                    return String(chars) + '9'
                }
            }
            return word + '9'
        }

        // 6: Circumflex (a->â, e->ê, o->ô) — prioritize valid Vietnamese middle-vowel nuclei first
        if (key == '6') {
            val (_, existingTone) = stripTone(chars)
            val toHat = mapOf('a' to 'â', 'ă' to 'â', 'e' to 'ê', 'o' to 'ô', 'ơ' to 'ô')
            val fromHat = mapOf('â' to 'a', 'ê' to 'e', 'ô' to 'o')

            // Prefer middle-nucleus pairs: iê, yê, uô, uâ, uê, oê, âu, ây, êu, ôi
            for (i in chars.indices) {
                val info = charMap[chars[i]] ?: continue
                val prev = if (i > 0) charMap[chars[i - 1]]?.base else null
                val next = if (i + 1 < chars.size) charMap[chars[i + 1]]?.base else null
                val isMiddleNucleus =
                    (info.base == 'e' && (prev == 'i' || prev == 'y' || prev == 'u' || prev == 'o' || next == 'u')) ||
                    (info.base == 'o' && (prev == 'u' || next == 'i')) ||
                    (info.base == 'a' && (prev == 'u' || next == 'u' || next == 'y'))
                if (isMiddleNucleus) {
                    val target = toHat[info.base]!!
                    chars[i] = makeVowel(target, info.tone, info.isUpper)
                    val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                    return String(out)
                }
            }

            for (i in chars.indices.reversed()) {
                val info = charMap[chars[i]] ?: continue
                toHat[info.base]?.let { target ->
                    chars[i] = makeVowel(target, info.tone, info.isUpper)
                    val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                    return String(out)
                }
                fromHat[info.base]?.let { back ->
                    chars[i] = makeVowel(back, info.tone, info.isUpper)
                    return String(chars) + '6'
                }
            }
            return word + '6'
        }

        // 7: Horn (uo->ươ, uu->ưu [NEVER uư], o->ơ, u->ư)
        if (key == '7') {
            val (_, existingTone) = stripTone(chars)

            // 1. Check uo -> ươ (e.g. nguoi -> ngươi, huou -> hươu, duoc -> được)
            for (i in chars.lastIndex downTo 1) {
                val c2 = charMap[chars[i]]
                val c1 = charMap[chars[i - 1]]
                if (c1 != null && c2 != null) {
                    if ((c1.base == 'u' || c1.base == 'ư') && (c2.base == 'o' || c2.base == 'ô')) {
                        val prevIsQ = i - 2 >= 0 && chars[i - 2].lowercaseChar() == 'q'
                        if (!prevIsQ) chars[i - 1] = makeVowel('ư', c1.tone, c1.isUpper)
                        chars[i] = makeVowel('ơ', c2.tone, c2.isUpper)
                        val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                        return String(out)
                    }
                    if (c1.base == 'ư' && c2.base == 'ơ') {
                        chars[i - 1] = makeVowel('u', c1.tone, c1.isUpper)
                        chars[i] = makeVowel('o', c2.tone, c2.isUpper)
                        return String(chars) + '7'
                    }
                }
            }

            // 2. Check uu -> ưu (ALWAYS horn the FIRST u, never uư: ưu, lưu, cứu, hữu, tối ưu)
            for (i in chars.lastIndex downTo 1) {
                val c2 = charMap[chars[i]]
                val c1 = charMap[chars[i - 1]]
                if (c1 != null && c2 != null) {
                    if (c1.base == 'u' && c2.base == 'u') {
                        chars[i - 1] = makeVowel('ư', c1.tone, c1.isUpper)
                        val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                        return String(out)
                    }
                    if (c1.base == 'ư' && c2.base == 'u') {
                        chars[i - 1] = makeVowel('u', c1.tone, c1.isUpper)
                        return String(chars) + '7'
                    }
                }
            }

            // 3. Single o/u vowel (prioritize o->ơ, then u->ư)
            for (i in chars.indices.reversed()) {
                val info = charMap[chars[i]] ?: continue
                when (info.base) {
                    'o', 'ô' -> {
                        chars[i] = makeVowel('ơ', info.tone, info.isUpper)
                        val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                        return String(out)
                    }
                    'u' -> {
                        // Skip u in "qu" when another vowel follows
                        if (i == 1 && chars[0].lowercaseChar() == 'q' && i + 1 < chars.size && isVowel(chars[i + 1])) {
                            continue
                        }
                        chars[i] = makeVowel('ư', info.tone, info.isUpper)
                        val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                        return String(out)
                    }
                    'ơ', 'ư' -> {
                        chars[i] = makeVowel(if (info.base == 'ơ') 'o' else 'u', info.tone, info.isUpper)
                        return String(chars) + '7'
                    }
                }
            }
            return word + '7'
        }

        // 8: Breve (a->ă)
        if (key == '8') {
            val (_, existingTone) = stripTone(chars)
            for (i in chars.indices.reversed()) {
                val info = charMap[chars[i]] ?: continue
                when (info.base) {
                    'a', 'â' -> {
                        chars[i] = makeVowel('ă', info.tone, info.isUpper)
                        val out = if (existingTone != 0) applyTone(chars, existingTone, modernTone) else chars
                        return String(out)
                    }
                    'ă' -> {
                        chars[i] = makeVowel('a', info.tone, info.isUpper)
                        return String(chars) + '8'
                    }
                }
            }
            return word + '8'
        }

        return word + key
    }

    fun expandMacro(word: String): String? {
        val mapped = defaultMacros[word.lowercase()] ?: return null
        val capFirst = word.isNotEmpty() && word[0].isUpperCase()
        return if (capFirst) mapped.replaceFirstChar { it.uppercaseChar() } else mapped
    }
}
