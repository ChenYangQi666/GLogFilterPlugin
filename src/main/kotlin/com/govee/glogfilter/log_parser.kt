package com.govee.glogfilter

import java.time.DateTimeException
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * 明文 safelog 头：
 * 2026-11-23 15:45:00.455 [tid-478393048640 safelog-writer] [I] OrderConfig syncListOrder()
 * 时间后面可以紧贴 [tid，也可以用空格或 Tab。
 */
private val HEADER_PATTERN: Regex =
    Regex("""^\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})\s*\[tid-(\d+)\s+([^\]]*)\]\s*\[([VDIWEA])\]\s*(.*)$""")

private val TIMESTAMP_PATTERN: Regex =
    Regex("""^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})$""")

private val LINE_BREAK: Regex = Regex("""\r?\n""")

private const val NANOSECONDS_PER_MILLISECOND: Int = 1_000_000

private val LEVELS: Map<String, LevelLetter> = LevelLetter.entries.associateBy { level: LevelLetter -> level.name }

fun parseLog(text: String): ParseResult {
    val rawLines: List<String> = text.split(LINE_BREAK)
    val opened: MutableList<OpenEntry> = mutableListOf()
    var headerCount: Int = 0
    var current: OpenEntry? = null
    rawLines.forEachIndexed { index: Int, rawLine: String ->
        val line: String = rawLine.removeSuffix("\r")
        val lineNumber: Int = index + 1
        val header: OpenEntry? = parseHeader(line, lineNumber)
        if (header != null) {
            headerCount += 1
            current = header
            opened.add(header)
            return@forEachIndexed
        }
        val openEntry: OpenEntry? = current
        if (openEntry != null) {
            openEntry.appendLine(line)
            return@forEachIndexed
        }
        opened.add(OpenEntry.orphan(line, lineNumber))
    }
    val entries: List<LogEntry> = opened.map { entry: OpenEntry -> entry.toEntry() }
    return ParseResult(entries = entries, headerCount = headerCount)
}

fun toDisplayRows(entries: List<LogEntry>): List<DisplayRow> {
    return entries.flatMap { entry: LogEntry ->
        entry.lines.mapIndexed { index: Int, text: String ->
            DisplayRow(
                lineNumber = entry.lineNumber + index,
                level = entry.level,
                text = text,
            )
        }
    }
}

private fun parseHeader(line: String, lineNumber: Int): OpenEntry? {
    val matched: MatchResult = HEADER_PATTERN.matchEntire(line) ?: return null
    val level: LevelLetter = LEVELS[matched.groupValues[4]] ?: return null
    val rest: String = matched.groupValues[5]
    val splitAt: Int = rest.indexOfFirst { character: Char -> character.isWhitespace() }
    val tag: String = if (splitAt == -1) rest else rest.substring(0, splitAt)
    val message: String = if (splitAt == -1) "" else rest.substring(splitAt).trim()
    return OpenEntry(
        lineNumber = lineNumber,
        level = level,
        tag = tag,
        message = message,
        timestampMs = parseTimestamp(matched.groupValues[1]),
        threadId = matched.groupValues[2],
        threadName = matched.groupValues[3].trim(),
        lines = mutableListOf(line),
    )
}

private fun parseTimestamp(value: String): Long? {
    val matched: MatchResult = TIMESTAMP_PATTERN.matchEntire(value) ?: return null
    return try {
        val dateTime: LocalDateTime = LocalDateTime.of(
            matched.groupValues[1].toInt(),
            matched.groupValues[2].toInt(),
            matched.groupValues[3].toInt(),
            matched.groupValues[4].toInt(),
            matched.groupValues[5].toInt(),
            matched.groupValues[6].toInt(),
            matched.groupValues[7].toInt() * NANOSECONDS_PER_MILLISECOND,
        )
        dateTime.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    } catch (err: DateTimeException) {
        null
    }
}

private class OpenEntry(
    val lineNumber: Int,
    val level: LevelLetter,
    val tag: String,
    var message: String,
    val timestampMs: Long?,
    val threadId: String,
    val threadName: String,
    val lines: MutableList<String>,
) {
    fun appendLine(line: String) {
        lines.add(line)
        message = if (message.isEmpty()) line else "$message\n$line"
    }

    fun toEntry(): LogEntry {
        return LogEntry(
            lineNumber = lineNumber,
            level = level,
            tag = tag,
            message = message,
            timestampMs = timestampMs,
            threadId = threadId,
            threadName = threadName,
            lines = lines.toList(),
        )
    }

    companion object {
        fun orphan(line: String, lineNumber: Int): OpenEntry {
            return OpenEntry(
                lineNumber = lineNumber,
                level = LevelLetter.I,
                tag = "",
                message = line,
                timestampMs = null,
                threadId = "",
                threadName = "",
                lines = mutableListOf(line),
            )
        }
    }
}
