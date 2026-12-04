package com.govee.glogfilter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ResultSearchTest {
    @Test
    fun findsEveryOccurrenceIgnoringCaseByDefault() {
        val rows = listOf(displayRow("Order order ORDER"), displayRow("other"))
        val outcome = searchDisplayRows(rows, "order", ResultSearchOptions())

        assertNull(outcome.error)
        assertEquals(3, outcome.matches.size)
        assertEquals(listOf(0, 0, 0), outcome.matches.map { it.rowIndex })
        assertEquals(listOf(0, 6, 12), outcome.matches.map { it.start })
    }

    @Test
    fun respectsMatchCase() {
        val rows = listOf(displayRow("Order order"))
        val insensitive = searchDisplayRows(rows, "order", ResultSearchOptions())
        val sensitive = searchDisplayRows(rows, "order", ResultSearchOptions(matchCase = true))

        assertEquals(2, insensitive.matches.size)
        assertEquals(1, sensitive.matches.size)
        assertEquals(6, sensitive.matches.single().start)
    }

    @Test
    fun matchesWholeWordsOnly() {
        val rows = listOf(displayRow("order OrderConfig order_config order-order"))
        val outcome = searchDisplayRows(rows, "order", ResultSearchOptions(wholeWords = true))

        assertNull(outcome.error)
        assertEquals(3, outcome.matches.size)
        assertEquals(listOf(0, 31, 37), outcome.matches.map { it.start })
    }

    @Test
    fun treatsQueryAsLiteralUnlessRegexIsEnabled() {
        val rows = listOf(displayRow("a.c aXc"))
        val literal = searchDisplayRows(rows, "a.c", ResultSearchOptions())
        val regex = searchDisplayRows(rows, "a.c", ResultSearchOptions(regex = true))

        assertEquals(1, literal.matches.size)
        assertEquals(2, regex.matches.size)
    }

    @Test
    fun supportsChineseTextAndReportsInvalidRegex() {
        val rows = listOf(displayRow("写入失败：账号同步失败"))
        val chinese = searchDisplayRows(rows, "失败", ResultSearchOptions())
        val invalid = searchDisplayRows(rows, "(", ResultSearchOptions(regex = true))

        assertEquals(2, chinese.matches.size)
        assertTrue(invalid.matches.isEmpty())
        assertTrue((invalid.error ?: "").contains("正则表达式无效"))
    }

    @Test
    fun emptyQueryHasNoMatchesAndZeroLengthRegexDoesNotLoop() {
        val rows = listOf(displayRow("ab"))
        val empty = searchDisplayRows(rows, "", ResultSearchOptions(regex = true))
        val zeroLength = searchDisplayRows(rows, "^|$", ResultSearchOptions(regex = true))

        assertTrue(empty.matches.isEmpty())
        assertNull(zeroLength.error)
        assertTrue(zeroLength.matches.isNotEmpty())
        assertTrue(zeroLength.matches.all { it.start <= it.end && it.end <= 2 })
    }

    @Test
    fun navigatesForwardAndBackwardWithWraparound() {
        assertEquals(0, advanceMatchIndex(-1, 3, backward = false))
        assertEquals(2, advanceMatchIndex(-1, 3, backward = true))
        assertEquals(1, advanceMatchIndex(0, 3, backward = false))
        assertEquals(2, advanceMatchIndex(0, 3, backward = true))
        assertEquals(0, advanceMatchIndex(2, 3, backward = false))
        assertEquals(1, advanceMatchIndex(2, 3, backward = true))
        assertEquals(-1, advanceMatchIndex(0, 0, backward = false))
    }
}

private fun displayRow(text: String): DisplayRow {
    return DisplayRow(lineNumber = 1, level = LevelLetter.I, text = text)
}
