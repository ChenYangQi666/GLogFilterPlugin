package com.govee.glogfilter

import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LogFileSupportTest {
    @Test
    fun supportsLogAndLogComprExtensionsCaseInsensitively() {
        assertTrue(isSupportedLogExtension("log"))
        assertTrue(isSupportedLogExtension("LOG"))
        assertTrue(isSupportedLogExtension("logcompr"))
        assertTrue(isSupportedLogExtension("LogCompr"))
        assertFalse(isSupportedLogExtension("txt"))
        assertFalse(isSupportedLogExtension(null))
    }
}

class LogFilterTest {
    @Test
    fun keepsEitherTag() {
        val outcome: FilterOutcome = filterEntries(ALL, "tag:OrderConfig tag:AccountSecureStore")
        assertNull(outcome.error)
        assertEquals(
            listOf("OrderConfig", "AccountSecureStore", "OrderConfig"),
            outcome.entries.map { item: LogEntry -> item.tag },
        )
    }

    @Test
    fun requiresTagAndMinimumLevel() {
        val outcome: FilterOutcome = filterEntries(ALL, "tag:OrderConfig level:W")
        assertNull(outcome.error)
        assertEquals(1, outcome.entries.size)
        assertEquals(LevelLetter.E, outcome.entries[0].level)
    }

    @Test
    fun keepsLevelAndMoreSevere() {
        val outcome: FilterOutcome = filterEntries(ALL, "level:I")
        assertEquals(4, outcome.entries.size)
        val warnings: FilterOutcome = filterEntries(ALL, "level:WARN")
        assertEquals(listOf(LevelLetter.W, LevelLetter.E), warnings.entries.map { item: LogEntry -> item.level })
    }

    @Test
    fun excludesTagAndHonorsGrouping() {
        val excluded: FilterOutcome = filterEntries(ALL, "-tag:GlobalCache")
        assertTrue(excluded.entries.none { item: LogEntry -> item.tag == "GlobalCache" })
        val grouped: FilterOutcome = filterEntries(ALL, "(tag:OrderConfig | tag:AccountSecureStore) & level:E")
        assertEquals(1, grouped.entries.size)
        assertEquals(LevelLetter.E, grouped.entries[0].level)
    }

    @Test
    fun treatsParenthesesInsideValueAsText() {
        val byTag: FilterOutcome = filterEntries(ALL, "tag:syncListOrder()")
        assertEquals(0, byTag.entries.size)
        val byMessage: FilterOutcome = filterEntries(ALL, "syncListOrder()")
        assertEquals(1, byMessage.entries.size)
        assertEquals("OrderConfig", byMessage.entries[0].tag)
    }

    @Test
    fun requiresBothMessagePatternsWhenAndIsExplicit() {
        val both: FilterOutcome = filterEntries(ALL, "message~:写入 & message~:IllegalStateException")
        assertEquals(1, both.entries.size)
        val either: FilterOutcome = filterEntries(ALL, "message~:写入 message~:命中")
        assertEquals(2, either.entries.size)
    }

    @Test
    fun matchesThreadNameOrIdExactly() {
        val outcome: FilterOutcome = filterEntries(ALL, "thread:safelog-writer")
        assertEquals(2, outcome.entries.size)
        assertTrue(outcome.entries.all { item: LogEntry -> item.threadName == "safelog-writer" })
        assertEquals(2, filterEntries(ALL, "thread:478393048640").entries.size)
        assertEquals(0, filterEntries(ALL, "thread:Safelog-writer").entries.size)
    }

    @Test
    fun rejectsEmptyIllegalLevelAndUnknownKey() {
        assertNull(parseQuery("   "))
        assertEquals(4, filterEntries(ALL, "  ").entries.size)
        assertFailsWith<QuerySyntaxError> { parseQuery("level:verbosee") }
        val bad: FilterOutcome = filterEntries(ALL, "level:verbosee")
        assertTrue((bad.error ?: "").contains("无法识别的级别"))
        assertFailsWith<QuerySyntaxError> { parseQuery("package:mine") }
    }

    @Test
    fun matchesTagIgnoringCaseAndPipeList() {
        val outcome: FilterOutcome = filterEntries(ALL, "tag:orderconfig|accountsecurestore")
        assertNull(outcome.error)
        assertEquals(
            listOf("OrderConfig", "AccountSecureStore", "OrderConfig"),
            outcome.entries.map { item: LogEntry -> item.tag },
        )
        val exact: FilterOutcome = filterEntries(ALL, "tag=:orderconfig")
        assertEquals(2, exact.entries.size)
        assertTrue(exact.entries.all { item: LogEntry -> item.tag == "OrderConfig" })
    }

    @Test
    fun keepsExactTagFromMatchingPrefix() {
        val node: QueryNode = assertNotNull(parseQuery("tag=:Order"))
        assertEquals(false, matches(ORDER_I, node))
        val exact: QueryNode = assertNotNull(parseQuery("tag=:OrderConfig"))
        assertEquals(true, matches(ORDER_I, exact))
    }

    @Test
    fun treatsColonAsExactAndTildeAsRegex() {
        val exact: QueryNode = assertNotNull(parseQuery("tag:Order"))
        assertEquals(false, matches(ORDER_I, exact))
        val fuzzy: QueryNode = assertNotNull(parseQuery("tag~:Order"))
        assertEquals(true, matches(ORDER_I, fuzzy))
        val pattern: QueryNode = assertNotNull(parseQuery("tag~:^order.*"))
        assertEquals(true, matches(ORDER_I, pattern))
    }

    @Test
    fun matchesMessageExactlyOrByRegex() {
        assertEquals(0, filterEntries(ALL, "message:syncListOrder()").entries.size)
        assertEquals(1, filterEntries(ALL, "message:\"syncListOrder() 已登\"").entries.size)
        assertEquals(1, filterEntries(ALL, "message~:syncListOrder").entries.size)
        assertEquals(0, filterEntries(listOf(entry(message = "OK")), "message:ok").entries.size)
    }

    @Test
    fun keepsPipeInsideRegexExclusion() {
        val system: LogEntry = entry(tag = "System", message = "boot")
        val ui: LogEntry = entry(tag = "UI", message = "draw")
        val mine: LogEntry = entry(tag = "MyActivity", message = "open")
        val outcome: FilterOutcome = filterEntries(listOf(system, ui, mine), "-tag~:System|UI")
        assertNull(outcome.error)
        assertEquals(listOf("MyActivity"), outcome.entries.map { item: LogEntry -> item.tag })
    }

    @Test
    fun requiresDebugLevelAndRetrofitTagTogether() {
        val retrofitDebug: LogEntry = entry(level = LevelLetter.D, tag = "Retrofit", message = "okhttp")
        val retrofitInfo: LogEntry = entry(level = LevelLetter.I, tag = "Retrofit", message = "other")
        val otherDebug: LogEntry = entry(level = LevelLetter.D, tag = "OkHttp", message = "retrofit call")
        val verbose: LogEntry = entry(level = LevelLetter.V, tag = "Retrofit", message = "body")
        val outcome: FilterOutcome = filterEntries(
            entries = listOf(retrofitDebug, retrofitInfo, otherDebug, verbose),
            query = "level:debug tag:retrofit",
        )
        assertNull(outcome.error)
        assertEquals(listOf(LevelLetter.D, LevelLetter.I), outcome.entries.map { item: LogEntry -> item.level })
        val named: FilterOutcome = filterEntries(listOf(retrofitDebug, verbose), "Level:DEBUG")
        assertEquals(listOf(LevelLetter.D), named.entries.map { item: LogEntry -> item.level })
    }

    @Test
    fun measuresAgeFromNewestLog() {
        val newestMs: Long = localTime(year = 2026, month = 11, day = 25, hour = 11, minute = 3, second = 0, millisecond = 0)
        val secondMs: Long = 1000L
        val older: LogEntry = entry(timestampMs = newestMs - 90 * secondMs, tag = "Retrofit", message = "old")
        val recent: LogEntry = entry(
            timestampMs = newestMs - 20 * secondMs,
            tag = "Retrofit",
            level = LevelLetter.W,
            message = "recent",
        )
        val newest: LogEntry = entry(timestampMs = newestMs, tag = "Other", level = LevelLetter.D, message = "now")
        val undated: LogEntry = entry(timestampMs = null, tag = "Retrofit", message = "no time")
        val rows: List<LogEntry> = listOf(older, recent, newest, undated)
        val withinMinute: FilterOutcome = filterEntries(rows, "age:1m")
        assertNull(withinMinute.error)
        assertEquals(listOf("recent", "now"), withinMinute.entries.map { item: LogEntry -> item.message })
        val withinNinety: FilterOutcome = filterEntries(rows, "age:1m30s")
        assertEquals(listOf("old", "recent", "now"), withinNinety.entries.map { item: LogEntry -> item.message })
        val olderThanHalfMinute: FilterOutcome = filterEntries(rows, "-age:30s")
        assertEquals(listOf("old", "no time"), olderThanHalfMinute.entries.map { item: LogEntry -> item.message })
    }

    @Test
    fun stacksLevelTagMessageAndAge() {
        val text: String = listOf(
            "2026-11-25 11:00:00.000[tid-1 main]\t[D]\tRetrofit heartbeat",
            "2026-11-25 11:02:10.000[tid-1 main]\t[D]\tRetrofitClient <-- 200",
            "2026-11-25 11:02:40.000[tid-1 main]\t[I]\tOkHttp skip retrofit",
            "2026-11-25 11:03:00.000[tid-1 main]\t[V]\tRetrofit verbose",
        ).joinToString("\n")
        val parsed: ParseResult = parseLog(text)
        val outcome: FilterOutcome = filterEntries(parsed.entries, "level:debug tag~:retrofit -message~:heartbeat age:1m")
        assertNull(outcome.error)
        assertEquals(1, outcome.entries.size)
        assertEquals("RetrofitClient", outcome.entries[0].tag)
        assertEquals("<-- 200", outcome.entries[0].message)
    }

    @Test
    fun keepsOnlyTheNamedLevelWithIs() {
        val debug: LogEntry = entry(level = LevelLetter.D, tag = "Retrofit", message = "ok")
        val info: LogEntry = entry(level = LevelLetter.I, tag = "Retrofit", message = "ok")
        val error: LogEntry = entry(level = LevelLetter.E, tag = "Other", message = "ok")
        val rows: List<LogEntry> = listOf(debug, info, error)
        val exact: FilterOutcome = filterEntries(rows, "is:Debug")
        assertNull(exact.error)
        assertEquals(listOf(LevelLetter.D), exact.entries.map { item: LogEntry -> item.level })
        val combined: FilterOutcome = filterEntries(rows, "is:debug tag:Retrofit")
        assertEquals(listOf(LevelLetter.D), combined.entries.map { item: LogEntry -> item.level })
        val either: FilterOutcome = filterEntries(rows, "is:debug|info")
        assertEquals(listOf(LevelLetter.D, LevelLetter.I), either.entries.map { item: LogEntry -> item.level })
    }

    @Test
    fun matchesCrashAndStackTraceWithIs() {
        val crash: LogEntry = entry(
            level = LevelLetter.E,
            message = "写入失败\njava.lang.IllegalStateException",
            lines = listOf("header", "java.lang.IllegalStateException"),
        )
        val plainError: LogEntry = entry(level = LevelLetter.E, message = "写入失败")
        val stackInfo: LogEntry = entry(
            level = LevelLetter.I,
            message = "调用栈",
            lines = listOf("header", "\tat com.govee.OrderConfig.write"),
        )
        val rows: List<LogEntry> = listOf(crash, plainError, stackInfo)
        assertEquals(listOf(crash), filterEntries(rows, "is:crash").entries)
        assertEquals(listOf(crash, stackInfo), filterEntries(rows, "is:stacktrace").entries)
    }

    @Test
    fun rejectsIllegalAgeAndLevelRegex() {
        assertFailsWith<QuerySyntaxError> { parseQuery("age:10") }
        assertFailsWith<QuerySyntaxError> { parseQuery("age~:1m") }
        assertFailsWith<QuerySyntaxError> { parseQuery("level~:debug") }
        assertFailsWith<QuerySyntaxError> { parseQuery("is:verbosee") }
        assertFailsWith<QuerySyntaxError> { parseQuery("is~:debug") }
        val bad: FilterOutcome = filterEntries(ALL, "age:10x")
        assertTrue((bad.error ?: "").contains("无法识别的时间范围"))
    }
}

class LogParserTest {
    @Test
    fun splitsSpacedHeader() {
        val parsed: ParseResult = parseLog(SPACE_LOG)
        assertEquals(3, parsed.headerCount)
        assertEquals(3, parsed.entries.size)
        assertEquals("OrderConfig", parsed.entries[0].tag)
        assertEquals(LevelLetter.I, parsed.entries[0].level)
        assertEquals("safelog-writer", parsed.entries[0].threadName)
        assertEquals("syncListOrder() 已登", parsed.entries[0].message)
        assertEquals(localTime(2026, 11, 23, 15, 45, 0, 455), parsed.entries[0].timestampMs)
        assertEquals("AccountSecureStore", parsed.entries[1].tag)
        assertEquals(LevelLetter.W, parsed.entries[1].level)
    }

    @Test
    fun keepsStackTraceOnPreviousEntry() {
        val parsed: ParseResult = parseLog(SPACE_LOG)
        val errorEntry: LogEntry = parsed.entries[2]
        assertEquals("OrderConfig", errorEntry.tag)
        assertEquals(LevelLetter.E, errorEntry.level)
        assertEquals(localTime(2026, 11, 23, 15, 45, 0, 457), errorEntry.timestampMs)
        assertEquals(3, errorEntry.lines.size)
        assertTrue(errorEntry.message.contains("IllegalStateException"))
        val rows: List<DisplayRow> = toDisplayRows(listOf(errorEntry))
        assertEquals(3, rows.size)
        assertEquals(4, rows[1].lineNumber)
    }

    @Test
    fun parsesTabHeaderStuckToTimestamp() {
        val line: String = " 2026-11-23 15:45:00.458[tid-9 worker]\t[I]\tDeviceInfoManager updateCache"
        val parsed: ParseResult = parseLog(line)
        assertEquals(1, parsed.headerCount)
        assertEquals("DeviceInfoManager", parsed.entries[0].tag)
        assertEquals("updateCache", parsed.entries[0].message)
        assertEquals("9", parsed.entries[0].threadId)
        assertEquals("worker", parsed.entries[0].threadName)
    }
}

private val SPACE_LOG: String = listOf(
    "2026-11-23 15:45:00.455 [tid-478393048640 safelog-writer] [I] OrderConfig syncListOrder() 已登",
    "2026-11-23 15:45:00.456 [tid-482215575632 com.govee.home] [W] AccountSecureStore loadAccount 命中",
    "2026-11-23 15:45:00.457 [tid-1 main] [E] OrderConfig 写入失败",
    "java.lang.IllegalStateException: boom",
    "\tat com.govee.OrderConfig.write(OrderConfig.kt:1)",
).joinToString("\n")

private fun localTime(
    year: Int,
    month: Int,
    day: Int,
    hour: Int,
    minute: Int,
    second: Int,
    millisecond: Int,
): Long {
    return LocalDateTime.of(year, month, day, hour, minute, second, millisecond * 1_000_000)
        .atZone(ZoneId.systemDefault())
        .toInstant()
        .toEpochMilli()
}

private fun entry(
    lineNumber: Int = 1,
    level: LevelLetter = LevelLetter.I,
    tag: String = "OrderConfig",
    message: String = "syncListOrder() 已登",
    timestampMs: Long? = localTime(2026, 11, 23, 15, 45, 0, 455),
    threadId: String = "478393048640",
    threadName: String = "safelog-writer",
    lines: List<String> = listOf("line"),
): LogEntry {
    return LogEntry(
        lineNumber = lineNumber,
        level = level,
        tag = tag,
        message = message,
        timestampMs = timestampMs,
        threadId = threadId,
        threadName = threadName,
        lines = lines,
    )
}

private val ORDER_I: LogEntry = entry()
private val ACCOUNT_W: LogEntry = entry(
    level = LevelLetter.W,
    tag = "AccountSecureStore",
    message = "loadAccount 命中",
    threadName = "com.govee.home",
    threadId = "482215575632",
)
private val ORDER_E: LogEntry = entry(
    level = LevelLetter.E,
    message = "写入失败\njava.lang.IllegalStateException",
)
private val CACHE_I: LogEntry = entry(
    tag = "GlobalCache",
    message = "取出 key=account",
    threadName = "main",
    threadId = "1",
)
private val ALL: List<LogEntry> = listOf(ORDER_I, ACCOUNT_W, ORDER_E, CACHE_I)
