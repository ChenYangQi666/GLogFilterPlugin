package com.govee.glogfilter

internal data class ResultSearchOptions(
    val matchCase: Boolean = false,
    val wholeWords: Boolean = false,
    val regex: Boolean = false,
)

internal data class ResultSearchMatch(
    val rowIndex: Int,
    val start: Int,
    val end: Int,
)

internal data class ResultSearchOutcome(
    val matches: List<ResultSearchMatch>,
    val error: String? = null,
) {
    companion object {
        val EMPTY: ResultSearchOutcome = ResultSearchOutcome(emptyList())
    }
}

internal fun searchDisplayRows(
    rows: List<DisplayRow>,
    query: String,
    options: ResultSearchOptions,
): ResultSearchOutcome {
    if (query.isEmpty()) {
        return ResultSearchOutcome.EMPTY
    }

    val pattern: Regex = try {
        Regex(buildSearchPattern(query, options), regexOptions(options.matchCase))
    } catch (err: IllegalArgumentException) {
        val detail: String = err.message?.lineSequence()?.firstOrNull() ?: "表达式格式不正确"
        return ResultSearchOutcome(emptyList(), "正则表达式无效：$detail")
    }

    val matches: MutableList<ResultSearchMatch> = mutableListOf()
    rows.forEachIndexed { rowIndex: Int, row: DisplayRow ->
        // Regex.findAll 会自行推进零长度匹配，不能在这里手动递增匹配位置。
        for (match in pattern.findAll(row.text)) {
            matches += ResultSearchMatch(
                rowIndex = rowIndex,
                start = match.range.first,
                end = match.range.last + 1,
            )
        }
    }
    return ResultSearchOutcome(matches)
}

internal fun advanceMatchIndex(currentIndex: Int, matchCount: Int, backward: Boolean): Int {
    if (matchCount == 0) {
        return -1
    }
    if (currentIndex !in 0 until matchCount) {
        return if (backward) matchCount - 1 else 0
    }
    return if (backward) {
        (currentIndex - 1 + matchCount) % matchCount
    } else {
        (currentIndex + 1) % matchCount
    }
}

private fun buildSearchPattern(query: String, options: ResultSearchOptions): String {
    val expression: String = if (options.regex) query else Regex.escape(query)
    if (!options.wholeWords) {
        return expression
    }
    return "(?<![\\p{L}\\p{N}_])(?:$expression)(?![\\p{L}\\p{N}_])"
}

private fun regexOptions(matchCase: Boolean): Set<RegexOption> {
    if (matchCase) {
        return emptySet()
    }
    return setOf(RegexOption.IGNORE_CASE)
}
