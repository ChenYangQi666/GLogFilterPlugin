package com.govee.glogfilter

/** 文件里的级别字母，声明顺序就是严重程度，从低到高。 */
enum class LevelLetter {
    V,
    D,
    I,
    W,
    E,
    A,
}

enum class LogKey {
    TAG,
    MESSAGE,
    LINE,
    THREAD,
}

enum class MatchMode {
    CONTAINS,
    EXACT,
    REGEX,
}

sealed interface QueryNode {
    data class And(val items: List<QueryNode>) : QueryNode
    data class Or(val items: List<QueryNode>) : QueryNode
    data class Not(val item: QueryNode) : QueryNode
    data class Text(val key: LogKey, val mode: MatchMode, val value: String) : QueryNode
    data class Level(val min: LevelLetter) : QueryNode
    data class Age(val maxAgeMs: Long) : QueryNode
    data class Is(val target: IsTarget) : QueryNode
}

/** is: 的目标。级别是精确等于，crash 和 stacktrace 按日志内容判断。 */
sealed interface IsTarget {
    data class Level(val level: LevelLetter) : IsTarget
    data object Crash : IsTarget
    data object Stacktrace : IsTarget
}

/** 一条日志。续行已经并进 lines 和 message，过滤时按整条判断。 */
data class LogEntry(
    val lineNumber: Int,
    val level: LevelLetter,
    val tag: String,
    val message: String,
    val timestampMs: Long?,
    val threadId: String,
    val threadName: String,
    val lines: List<String>,
)

data class ParseResult(
    val entries: List<LogEntry>,
    val headerCount: Int,
)

data class DisplayRow(
    val lineNumber: Int,
    val level: LevelLetter,
    val text: String,
)

data class FilterOutcome(
    val entries: List<LogEntry>,
    val error: String?,
)

data class FilterContext(
    val newestTimestampMs: Long?,
)

class QuerySyntaxError(message: String) : RuntimeException(message)
