package com.govee.glogfilter

import java.util.Locale
import java.util.regex.PatternSyntaxException

private val KEYS: Set<String> = setOf("tag", "message", "line", "thread", "level", "age", "is")

private const val MILLISECONDS_PER_SECOND: Long = 1000L
private const val SECONDS_PER_MINUTE: Long = 60L
private const val MINUTES_PER_HOUR: Long = 60L
private const val HOURS_PER_DAY: Long = 24L

private val AGE_UNIT_MS: Map<String, Long> = mapOf(
    "s" to MILLISECONDS_PER_SECOND,
    "m" to SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND,
    "h" to MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND,
    "d" to HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND,
)

private val AGE_PATTERN: Regex = Regex("""^(?:\d+[smhd])+$""")
private val AGE_PART_PATTERN: Regex = Regex("""\d+[smhd]""")

private val LEVEL_ALIASES: Map<String, LevelLetter> = mapOf(
    "V" to LevelLetter.V,
    "VERBOSE" to LevelLetter.V,
    "D" to LevelLetter.D,
    "DEBUG" to LevelLetter.D,
    "I" to LevelLetter.I,
    "INFO" to LevelLetter.I,
    "W" to LevelLetter.W,
    "WARN" to LevelLetter.W,
    "WARNING" to LevelLetter.W,
    "E" to LevelLetter.E,
    "ERROR" to LevelLetter.E,
    "A" to LevelLetter.A,
    "ASSERT" to LevelLetter.A,
)

/**
 * 空条件表示全部保留。
 * 空格是并且；同一个字段、同一种匹配连续写多次是或者。
 * key:value 精确匹配，key~:value 是正则。
 * age 以文件中最新一条日志的时间为终点。
 */
fun parseQuery(source: String): QueryNode? {
    val parser: QueryParser = QueryParser(source)
    return parser.parse()
}

private class QueryParser(private val source: String) {
    private var index: Int = 0

    fun parse(): QueryNode? {
        skipWhitespace()
        if (isAtEnd()) {
            return null
        }
        val node: QueryNode = parseOr()
        skipWhitespace()
        if (!isAtEnd()) {
            throw QuerySyntaxError("过滤条件有无法识别的内容")
        }
        return node
    }

    private fun parseOr(): QueryNode {
        var left: QueryNode = parseAnd()
        while (consumeSymbol("|")) {
            val right: QueryNode = parseAnd()
            left = QueryNode.Or(items = listOf(left, right))
        }
        return left
    }

    private fun parseAnd(): QueryNode {
        var left: QueryNode = parseJuxtaposition()
        while (consumeSymbol("&")) {
            val right: QueryNode = parseJuxtaposition()
            left = QueryNode.And(items = listOf(left, right))
        }
        return left
    }

    /** 仅用空格隔开的一组条件。相同字段折成或者。 */
    private fun parseJuxtaposition(): QueryNode {
        val items: MutableList<QueryNode> = mutableListOf(parseUnary())
        while (hasJuxtaposedTerm()) {
            items.add(parseUnary())
        }
        return foldSameKey(items)
    }

    private fun parseUnary(): QueryNode {
        skipWhitespace()
        if (consumeSymbol("(")) {
            val inner: QueryNode = parseOr()
            if (!consumeSymbol(")")) {
                throw QuerySyntaxError("缺少右括号")
            }
            return inner
        }
        if (peek() == '-') {
            index += 1
            return QueryNode.Not(item = parseTerm())
        }
        return parseTerm()
    }

    private fun parseTerm(): QueryNode {
        skipWhitespace()
        val keyed: QueryNode? = tryParseKeyed()
        if (keyed != null) {
            return keyed
        }
        val unknownKey: String? = peekUnknownKey()
        if (unknownKey != null) {
            throw QuerySyntaxError("不支持的字段 $unknownKey")
        }
        val value: String = readValue()
        if (value.isEmpty()) {
            throw QuerySyntaxError("过滤条件不完整")
        }
        return QueryNode.Text(key = LogKey.MESSAGE, mode = MatchMode.CONTAINS, value = value)
    }

    private fun peekUnknownKey(): String? {
        val start: Int = index
        val ident: String = readIdent()
        if (ident.isEmpty() || KEYS.contains(ident)) {
            index = start
            return null
        }
        if (peek() == '~' || peek() == '=') {
            index += 1
        }
        val isKeySyntax: Boolean = peek() == ':'
        index = start
        if (!isKeySyntax) {
            return null
        }
        return ident
    }

    private fun tryParseKeyed(): QueryNode? {
        val start: Int = index
        val ident: String = readIdent()
        if (!KEYS.contains(ident)) {
            index = start
            return null
        }
        val mode: MatchMode = readMode() ?: run {
            index = start
            return null
        }
        if (peek() != ':') {
            index = start
            return null
        }
        index += 1
        var value: String = readValue()
        if (value.isEmpty()) {
            throw QuerySyntaxError("过滤条件缺少内容")
        }
        val special: QueryNode? = finishSpecialKey(ident, mode, value)
        if (special != null) {
            return special
        }
        if (mode == MatchMode.REGEX) {
            value = joinPipeValue(value)
        }
        validateRegex(mode, value)
        if (ident == "tag" && mode != MatchMode.REGEX) {
            return finishTagTerm(mode, value)
        }
        return QueryNode.Text(key = logKey(ident), mode = mode, value = value)
    }

    private fun readMode(): MatchMode? {
        if (peek() == '~') {
            index += 1
            return MatchMode.REGEX
        }
        if (peek() == '=') {
            index += 1
            return MatchMode.EXACT
        }
        return MatchMode.EXACT
    }

    private fun finishSpecialKey(ident: String, mode: MatchMode, value: String): QueryNode? {
        if (ident == "level") {
            if (mode == MatchMode.REGEX) {
                throw QuerySyntaxError("level 只支持 level:debug 这种写法")
            }
            return QueryNode.Level(min = parseLevel(value))
        }
        if (ident == "age") {
            if (mode == MatchMode.REGEX) {
                throw QuerySyntaxError("age 只支持 age:30s、age:5m、age:2h、age:1d 这种写法")
            }
            return QueryNode.Age(maxAgeMs = parseAge(value))
        }
        if (ident == "is") {
            if (mode == MatchMode.REGEX) {
                throw QuerySyntaxError("is 只支持 is:debug、is:crash、is:stacktrace 这种写法")
            }
            return finishIsTerm(value)
        }
        return null
    }

    /** is:debug|info 是多个精确条件。右边如果又是字段，交给外层的或运算。 */
    private fun finishIsTerm(first: String): QueryNode {
        val values: MutableList<String> = mutableListOf(first)
        while (consumeTagAlternative()) {
            val next: String = readValue()
            if (next.isEmpty()) {
                throw QuerySyntaxError("过滤条件缺少内容")
            }
            values.add(next)
        }
        val nodes: List<QueryNode> = values.map { item: String -> QueryNode.Is(target = parseIs(item)) }
        if (nodes.size == 1) {
            return nodes[0]
        }
        return QueryNode.Or(items = nodes)
    }

    /** 正则里的竖线属于表达式，除非竖线右边又是一个新的条件。 */
    private fun joinPipeValue(first: String): String {
        val parts: MutableList<String> = mutableListOf(first)
        while (consumeTagAlternative()) {
            val next: String = readValue()
            if (next.isEmpty()) {
                throw QuerySyntaxError("过滤条件缺少内容")
            }
            parts.add(next)
        }
        return parts.joinToString("|")
    }

    /**
     * tag:aaa|bbb|ccc 里的竖线是多个 Tag。
     * tag:aaa | tag:bbb 这种右边又是字段的，仍交给外层的或运算。
     */
    private fun finishTagTerm(mode: MatchMode, first: String): QueryNode {
        val values: MutableList<String> = mutableListOf(first)
        while (consumeTagAlternative()) {
            val next: String = readValue()
            if (next.isEmpty()) {
                throw QuerySyntaxError("过滤条件缺少内容")
            }
            validateRegex(mode, next)
            values.add(next)
        }
        val nodes: List<QueryNode> = values.map { item: String ->
            QueryNode.Text(key = LogKey.TAG, mode = mode, value = item)
        }
        if (nodes.size == 1) {
            return nodes[0]
        }
        return QueryNode.Or(items = nodes)
    }

    private fun consumeTagAlternative(): Boolean {
        val start: Int = index
        skipWhitespace()
        if (peek() != '|') {
            index = start
            return false
        }
        index += 1
        skipWhitespace()
        if (lookaheadIsKeyedTerm() || peek() == '(' || peek() == '-' || peek() == '&' || peek() == ')' || isAtEnd()) {
            index = start
            return false
        }
        if (peek() == '|') {
            throw QuerySyntaxError("过滤条件缺少内容")
        }
        return true
    }

    private fun lookaheadIsKeyedTerm(): Boolean {
        val start: Int = index
        val ident: String = readIdent()
        if (!KEYS.contains(ident)) {
            index = start
            return false
        }
        if (peek() == '~' || peek() == '=') {
            index += 1
        }
        val keyed: Boolean = peek() == ':'
        index = start
        return keyed
    }

    private fun validateRegex(mode: MatchMode, value: String) {
        if (mode != MatchMode.REGEX) {
            return
        }
        try {
            Regex(value)
        } catch (err: PatternSyntaxException) {
            throw QuerySyntaxError("正则无效：$value")
        }
    }

    private fun hasJuxtaposedTerm(): Boolean {
        val start: Int = index
        skipWhitespace()
        val next: Char? = peek()
        val hasTerm: Boolean = next != null && next != '|' && next != '&' && next != ')'
        if (!hasTerm) {
            index = start
        }
        return hasTerm
    }

    private fun consumeSymbol(symbol: String): Boolean {
        skipWhitespace()
        if (!source.startsWith(symbol, index)) {
            return false
        }
        index += symbol.length
        return true
    }

    private fun readIdent(): String {
        val start: Int = index
        while (peek()?.isLetter() == true) {
            index += 1
        }
        return source.substring(start, index).lowercase(Locale.ROOT)
    }

    /** 值读到空格、&、| 或用来闭合分组的右括号。括号可以出现在值里面。 */
    private fun readValue(): String {
        skipWhitespace()
        if (peek() == '"') {
            return readQuoted()
        }
        val start: Int = index
        var depth: Int = 0
        while (!isAtEnd()) {
            val current: Char = peek() ?: break
            if (current == '(') {
                depth += 1
                index += 1
                continue
            }
            if (current == ')') {
                if (depth == 0) {
                    break
                }
                depth -= 1
                index += 1
                continue
            }
            if (depth == 0 && (current == '|' || current == '&' || current.isWhitespace())) {
                break
            }
            index += 1
        }
        return source.substring(start, index)
    }

    private fun readQuoted(): String {
        index += 1
        val start: Int = index
        while (!isAtEnd() && peek() != '"') {
            index += 1
        }
        if (peek() != '"') {
            throw QuerySyntaxError("字符串缺少结束引号")
        }
        val value: String = source.substring(start, index)
        index += 1
        return value
    }

    private fun skipWhitespace() {
        while (peek()?.isWhitespace() == true) {
            index += 1
        }
    }

    private fun peek(): Char? {
        return source.getOrNull(index)
    }

    private fun isAtEnd(): Boolean {
        return index >= source.length
    }
}

private fun parseAge(value: String): Long {
    val normalized: String = value.lowercase(Locale.ROOT)
    if (!AGE_PATTERN.matches(normalized)) {
        throw QuerySyntaxError("无法识别的时间范围 $value，请写成 30s、5m、2h 或 1d")
    }
    return AGE_PART_PATTERN.findAll(normalized).fold(0L) { totalMs: Long, part: MatchResult ->
        val token: String = part.value
        val unit: String = token.takeLast(1)
        val amount: Long = token.dropLast(1).toLong()
        val unitMs: Long = AGE_UNIT_MS[unit] ?: 0L
        totalMs + amount * unitMs
    }
}

private fun parseIs(value: String): IsTarget {
    val normalized: String = value.lowercase(Locale.ROOT)
    if (normalized == "crash") {
        return IsTarget.Crash
    }
    if (normalized == "stacktrace") {
        return IsTarget.Stacktrace
    }
    val level: LevelLetter? = LEVEL_ALIASES[value.uppercase(Locale.ROOT)]
    if (level == null) {
        throw QuerySyntaxError("无法识别的 is 条件 $value，请写成 is:debug、is:crash 或 is:stacktrace")
    }
    return IsTarget.Level(level = level)
}

private fun parseLevel(value: String): LevelLetter {
    val level: LevelLetter? = LEVEL_ALIASES[value.uppercase(Locale.ROOT)]
    if (level == null) {
        throw QuerySyntaxError("无法识别的级别 $value")
    }
    return level
}

private fun logKey(ident: String): LogKey {
    return when (ident) {
        "tag" -> LogKey.TAG
        "message" -> LogKey.MESSAGE
        "line" -> LogKey.LINE
        "thread" -> LogKey.THREAD
        else -> throw QuerySyntaxError("不支持的字段 $ident")
    }
}

private fun foldSameKey(items: List<QueryNode>): QueryNode {
    if (items.size == 1) {
        return items[0]
    }
    val buckets: MutableList<MutableList<QueryNode>> = mutableListOf()
    val indexByKey: MutableMap<Pair<LogKey, MatchMode>, Int> = mutableMapOf()
    items.forEach { item: QueryNode ->
        val key: Pair<LogKey, MatchMode>? = positiveTextKey(item)
        if (key == null) {
            buckets.add(mutableListOf(item))
            return@forEach
        }
        val existing: Int? = indexByKey[key]
        if (existing == null) {
            indexByKey[key] = buckets.size
            buckets.add(mutableListOf(item))
            return@forEach
        }
        buckets[existing].add(item)
    }
    val folded: List<QueryNode> = buckets.map { bucket: MutableList<QueryNode> ->
        if (bucket.size == 1) {
            bucket[0]
        } else {
            QueryNode.Or(items = bucket.toList())
        }
    }
    if (folded.size == 1) {
        return folded[0]
    }
    return QueryNode.And(items = folded)
}

private fun positiveTextKey(item: QueryNode): Pair<LogKey, MatchMode>? {
    val text: QueryNode.Text = item as? QueryNode.Text ?: return null
    return text.key to text.mode
}
