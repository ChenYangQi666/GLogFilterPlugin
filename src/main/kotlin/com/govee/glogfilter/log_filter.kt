package com.govee.glogfilter

import java.util.Locale

fun filterEntries(entries: List<LogEntry>, query: String): FilterOutcome {
    return try {
        val node: QueryNode? = parseQuery(query)
        val context: FilterContext = FilterContext(newestTimestampMs = findNewestTimestamp(entries))
        val matched: List<LogEntry> = if (node == null) {
            entries.toList()
        } else {
            entries.filter { entry: LogEntry -> matches(entry, node, context) }
        }
        FilterOutcome(entries = matched, error = null)
    } catch (err: QuerySyntaxError) {
        FilterOutcome(entries = entries, error = err.message)
    }
}

fun matches(
    entry: LogEntry,
    node: QueryNode,
    context: FilterContext = FilterContext(newestTimestampMs = null),
): Boolean {
    return when (node) {
        is QueryNode.And -> node.items.all { item: QueryNode -> matches(entry, item, context) }
        is QueryNode.Or -> node.items.any { item: QueryNode -> matches(entry, item, context) }
        is QueryNode.Not -> !matches(entry, node.item, context)
        is QueryNode.Level -> entry.level.ordinal >= node.min.ordinal
        is QueryNode.Age -> matchesAge(entry, node.maxAgeMs, context.newestTimestampMs)
        is QueryNode.Is -> matchesIs(entry, node.target)
        is QueryNode.Text -> matchField(entry, node.key, node.mode, node.value)
    }
}

private fun findNewestTimestamp(entries: List<LogEntry>): Long? {
    return entries.fold(null as Long?) { newest: Long?, entry: LogEntry ->
        val timestampMs: Long = entry.timestampMs ?: return@fold newest
        if (newest == null || timestampMs > newest) timestampMs else newest
    }
}

private fun matchesIs(entry: LogEntry, target: IsTarget): Boolean {
    return when (target) {
        is IsTarget.Level -> entry.level == target.level
        IsTarget.Crash -> isCrash(entry)
        IsTarget.Stacktrace -> hasStackTrace(entry)
    }
}

private fun isCrash(entry: LogEntry): Boolean {
    val isSevere: Boolean = entry.level == LevelLetter.E || entry.level == LevelLetter.A
    return isSevere && hasStackTrace(entry)
}

private fun hasStackTrace(entry: LogEntry): Boolean {
    if (entry.lines.size > 1) {
        return true
    }
    return entry.message.contains("Exception") || entry.message.contains("\tat ")
}

private fun matchesAge(entry: LogEntry, maxAgeMs: Long, newestTimestampMs: Long?): Boolean {
    val timestampMs: Long = entry.timestampMs ?: return false
    val newestMs: Long = newestTimestampMs ?: return false
    val ageMs: Long = newestMs - timestampMs
    return ageMs <= maxAgeMs
}

private fun matchField(entry: LogEntry, key: LogKey, mode: MatchMode, value: String): Boolean {
    if (key == LogKey.THREAD && mode == MatchMode.EXACT) {
        return entry.threadId == value || entry.threadName == value
    }
    val ignoreCase: Boolean = key == LogKey.TAG
    return matchText(fieldText(entry, key), mode, value, ignoreCase)
}

private fun fieldText(entry: LogEntry, key: LogKey): String {
    return when (key) {
        LogKey.TAG -> entry.tag
        LogKey.MESSAGE -> entry.message
        LogKey.LINE -> entry.lines.joinToString("\n")
        LogKey.THREAD -> "${entry.threadId} ${entry.threadName}"
    }
}

private fun matchText(haystack: String, mode: MatchMode, value: String, ignoreCase: Boolean): Boolean {
    val left: String = if (ignoreCase) haystack.lowercase(Locale.ROOT) else haystack
    val right: String = if (ignoreCase) value.lowercase(Locale.ROOT) else value
    return when (mode) {
        MatchMode.CONTAINS -> left.contains(right)
        MatchMode.EXACT -> left == right
        MatchMode.REGEX -> Regex(value, regexOptions(ignoreCase)).containsMatchIn(haystack)
    }
}

private fun regexOptions(ignoreCase: Boolean): Set<RegexOption> {
    if (!ignoreCase) {
        return emptySet()
    }
    return setOf(RegexOption.IGNORE_CASE)
}
