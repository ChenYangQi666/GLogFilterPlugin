package com.govee.glogfilter

import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.project.Project

private const val HISTORY_KEY: String = "glogfilter.history"
private const val HISTORY_LIMIT: Int = 20

internal fun readQueryHistory(project: Project): List<String> {
    val stored: String = PropertiesComponent.getInstance(project).getValue(HISTORY_KEY, "")
    if (stored.isEmpty()) {
        return emptyList()
    }
    return stored.split('\n').filter { item: String -> item.isNotEmpty() }
}

internal fun rememberQuery(project: Project, query: String): List<String> {
    val trimmed: String = query.trim()
    val current: List<String> = readQueryHistory(project)
    if (trimmed.isEmpty()) {
        return current
    }
    val next: List<String> = listOf(trimmed).plus(current.filter { item: String -> item != trimmed }).take(HISTORY_LIMIT)
    PropertiesComponent.getInstance(project).setValue(HISTORY_KEY, next.joinToString("\n"))
    return next
}
