package com.govee.glogfilter

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.ProgressManager
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.ComboBox
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.ui.ColoredListCellRenderer
import com.intellij.ui.JBColor
import com.intellij.ui.SimpleTextAttributes
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBList
import com.intellij.ui.components.JBScrollPane
import com.intellij.util.ui.JBUI
import java.awt.BorderLayout
import java.awt.Color
import java.awt.Component
import java.awt.Font
import java.awt.Rectangle
import java.awt.Toolkit
import java.awt.event.ItemEvent
import java.awt.event.KeyEvent
import java.awt.event.MouseAdapter
import java.awt.event.MouseEvent
import javax.swing.DefaultComboBoxModel
import javax.swing.DefaultListModel
import javax.swing.JButton
import javax.swing.JComponent
import javax.swing.JList
import javax.swing.JPanel
import javax.swing.JTextField
import javax.swing.KeyStroke
import javax.swing.ListSelectionModel
import javax.swing.SwingUtilities

private const val QUERY_HINT: String = "level:debug tag:Retrofit age:30m"
private const val LOG_FONT_SIZE: Int = 12
private const val LOG_ROW_HEIGHT: Int = 20
private const val LINE_NUMBER_WIDTH: Int = 6

private val VERBOSE_COLOR: Color = JBColor(Color(0x6B6B6B), Color(0x9A9A9A))
private val DEBUG_COLOR: Color = JBColor(Color(0x1F6FEB), Color(0x79B8FF))
private val INFO_COLOR: Color = JBColor(Color(0x1A7F37), Color(0x7EE787))
private val WARN_COLOR: Color = JBColor(Color(0x9A6700), Color(0xD4A72C))
private val ERROR_COLOR: Color = JBColor(Color(0xCF222E), Color(0xFF7B72))
private val ASSERT_COLOR: Color = JBColor(Color(0x8250DF), Color(0xD2A8FF))
private val SEARCH_MATCH_BACKGROUND: Color = JBColor(Color(0xFFE69D), Color(0x7A6400))
private val SEARCH_CURRENT_BACKGROUND: Color = JBColor(Color(0xFFB84D), Color(0xB56A00))
private val SEARCH_MATCH_FOREGROUND: Color = JBColor(Color(0x1B1B1B), Color(0xFFFFFF))

class LogFilterPanel(private val project: Project) {
    private val queryField: ComboBox<String> = ComboBox()
    private val errorLabel: JBLabel = JBLabel()
    private val listModel: DefaultListModel<DisplayRow> = DefaultListModel()
    private val rowList: JBList<DisplayRow> = object : JBList<DisplayRow>(listModel) {
        override fun getScrollableTracksViewportWidth(): Boolean = false
    }
    private val statusLabel: JBLabel = JBLabel("打开 .log 或 .logcompr 文件后，用 Tools → GLog：过滤当前日志")
    private val updateButton: JButton = JButton("更新")
    private val resultRows: MutableList<DisplayRow> = mutableListOf()
    private val searchBar: ResultSearchBar = ResultSearchBar(
        onFind = ::findMatch,
        onQueryChanged = ::invalidateSearch,
        onClose = ::closeSearch,
    )
    private var searchOutcome: ResultSearchOutcome = ResultSearchOutcome.EMPTY
    private var matchesByRow: Map<Int, List<IndexedValue<ResultSearchMatch>>> = emptyMap()
    private var currentMatchIndex: Int = -1
    private var searchDirty: Boolean = true
    private var searchActive: Boolean = false
    private var currentFile: VirtualFile? = null
    private var requestId: Int = 0
    private var isRefreshingHistory: Boolean = false

    val component: JComponent = buildComponent()

    init {
        wireQueryField()
        wireList()
        installFindShortcut()
        refreshHistory(readQueryHistory(project), "")
    }

    fun load(file: VirtualFile) {
        currentFile = file
        statusLabel.text = "正在读取 ${file.name}"
        val request: Int = nextRequestId()
        val query: String = readQuery()
        ProgressManager.getInstance().run(object : Task.Backgroundable(project, "读取日志", false) {
            override fun run(indicator: ProgressIndicator) {
                publishFile(request, file, query)
            }
        })
    }

    private fun publishFile(request: Int, file: VirtualFile, query: String) {
        try {
            val text: String = readFileText(file)
            val parsed: ParseResult = parseLog(text)
            showParsed(request, file, parsed, query, recordHistory = false)
        } catch (err: Exception) {
            showError(request, "读取日志失败：${err.message ?: "未知错误"}")
        }
    }

    private fun applyCurrent() {
        val file: VirtualFile = currentFile ?: return
        val query: String = readQuery()
        val request: Int = nextRequestId()
        ProgressManager.getInstance().run(object : Task.Backgroundable(project, "过滤日志", false) {
            override fun run(indicator: ProgressIndicator) {
                publishFile(request, file, query, recordHistory = true)
            }
        })
    }

    private fun publishFile(request: Int, file: VirtualFile, query: String, recordHistory: Boolean) {
        try {
            val text: String = readFileText(file)
            val parsed: ParseResult = parseLog(text)
            showParsed(request, file, parsed, query, recordHistory)
        } catch (err: Exception) {
            showError(request, "读取日志失败：${err.message ?: "未知错误"}")
        }
    }

    private fun showParsed(
        request: Int,
        file: VirtualFile,
        parsed: ParseResult,
        query: String,
        recordHistory: Boolean,
    ) {
        val outcome: FilterOutcome = filterEntries(parsed.entries, query)
        ApplicationManager.getApplication().invokeLater {
            if (project.isDisposed || request != requestId || currentFile != file) {
                return@invokeLater
            }
            if (outcome.error != null) {
                errorLabel.text = outcome.error
                return@invokeLater
            }
            errorLabel.text = ""
            replaceRows(toDisplayRows(outcome.entries))
            statusLabel.text = statusText(parsed, outcome.entries.size)
            if (recordHistory) {
                val history: List<String> = rememberQuery(project, query)
                refreshHistory(history, query)
            }
        }
    }

    private fun showError(request: Int, message: String) {
        ApplicationManager.getApplication().invokeLater {
            if (project.isDisposed || request != requestId) {
                return@invokeLater
            }
            errorLabel.text = message
            statusLabel.text = message
        }
    }

    private fun readFileText(file: VirtualFile): String {
        return ApplicationManager.getApplication().runReadAction<String> {
            val bytes: ByteArray = file.contentsToByteArray()
            String(bytes, Charsets.UTF_8)
        }
    }

    private fun replaceRows(rows: List<DisplayRow>) {
        listModel.clear()
        rows.forEach { row: DisplayRow -> listModel.addElement(row) }
        resultRows.clear()
        resultRows.addAll(rows)
        rowList.emptyText.text = "没有匹配的日志"
        if (searchActive) {
            searchDirty = true
            findMatch(backward = false)
        } else {
            clearSearchPresentation()
        }
    }

    private fun statusText(parsed: ParseResult, matchedCount: Int): String {
        val summary: String = "匹配 $matchedCount 条 / 共 ${parsed.entries.size} 条"
        if (parsed.entries.isNotEmpty() && parsed.headerCount == 0) {
            return "$summary    未识别到 Govee 日志头，请确认是明文 safelog"
        }
        return summary
    }

    private fun nextRequestId(): Int {
        requestId += 1
        return requestId
    }

    private fun wireQueryField() {
        queryField.isEditable = true
        val editorComponent: Component = queryField.editor.editorComponent
        if (editorComponent is JTextField) {
            editorComponent.toolTipText = QUERY_HINT
            editorComponent.addActionListener { applyCurrent() }
        }
        updateButton.addActionListener { applyCurrent() }
        queryField.addItemListener { event: ItemEvent ->
            if (isRefreshingHistory || event.stateChange != ItemEvent.SELECTED) {
                return@addItemListener
            }
            applyCurrent()
        }
    }

    private fun wireList() {
        rowList.selectionMode = ListSelectionModel.SINGLE_SELECTION
        rowList.fixedCellHeight = LOG_ROW_HEIGHT
        rowList.font = Font(Font.MONOSPACED, Font.PLAIN, LOG_FONT_SIZE)
        rowList.cellRenderer = LogLineRenderer(
            matchesByRow = { matchesByRow },
            currentMatchIndex = { currentMatchIndex },
        )
        rowList.emptyText.text = "没有匹配的日志"
        rowList.autoscrolls = true
        rowList.addMouseListener(object : MouseAdapter() {
            override fun mouseClicked(event: MouseEvent) {
                openClickedRow(event)
            }
        })
    }

    private fun openClickedRow(event: MouseEvent) {
        val index: Int = rowList.locationToIndex(event.point)
        if (index < 0) {
            return
        }
        val row: DisplayRow = listModel.getElementAt(index)
        val file: VirtualFile = currentFile ?: return
        val lineIndex: Int = (row.lineNumber - 1).coerceAtLeast(0)
        OpenFileDescriptor(project, file, lineIndex, 0).navigate(true)
    }

    private fun refreshHistory(history: List<String>, keepText: String) {
        isRefreshingHistory = true
        val model: DefaultComboBoxModel<String> = DefaultComboBoxModel()
        history.forEach { item: String -> model.addElement(item) }
        queryField.model = model
        setQueryText(keepText)
        isRefreshingHistory = false
    }

    private fun readQuery(): String {
        val editorComponent: Component = queryField.editor.editorComponent
        if (editorComponent is JTextField) {
            return editorComponent.text
        }
        return ""
    }

    private fun setQueryText(value: String) {
        val editorComponent: Component = queryField.editor.editorComponent
        if (editorComponent is JTextField) {
            editorComponent.text = value
            return
        }
        queryField.selectedItem = value
    }

    private fun buildComponent(): JComponent {
        val root: JPanel = JPanel(BorderLayout(0, JBUI.scale(4)))
        root.border = JBUI.Borders.empty(8)
        root.add(buildQueryBar(), BorderLayout.NORTH)
        val results: JPanel = JPanel(BorderLayout())
        results.add(searchBar, BorderLayout.NORTH)
        results.add(JBScrollPane(rowList), BorderLayout.CENTER)
        root.add(results, BorderLayout.CENTER)
        root.add(statusLabel, BorderLayout.SOUTH)
        return root
    }

    private fun installFindShortcut() {
        val shortcut: KeyStroke = KeyStroke.getKeyStroke(
            KeyEvent.VK_F,
            Toolkit.getDefaultToolkit().menuShortcutKeyMaskEx,
        )
        component.registerKeyboardAction(
            { showSearch() },
            shortcut,
            JComponent.WHEN_ANCESTOR_OF_FOCUSED_COMPONENT,
        )
        component.registerKeyboardAction(
            { if (searchBar.isVisible) closeSearch() },
            KeyStroke.getKeyStroke(KeyEvent.VK_ESCAPE, 0),
            JComponent.WHEN_ANCESTOR_OF_FOCUSED_COMPONENT,
        )
    }

    private fun showSearch() {
        searchBar.focusAndSelect()
    }

    private fun closeSearch() {
        searchBar.isVisible = false
        clearSearchPresentation()
        rowList.requestFocusInWindow()
    }

    private fun invalidateSearch() {
        searchDirty = true
        searchActive = false
        currentMatchIndex = -1
        searchOutcome = ResultSearchOutcome.EMPTY
        matchesByRow = emptyMap()
        searchBar.clearStatus()
        rowList.repaint()
    }

    private fun clearSearchPresentation() {
        searchDirty = true
        searchActive = false
        currentMatchIndex = -1
        searchOutcome = ResultSearchOutcome.EMPTY
        matchesByRow = emptyMap()
        searchBar.clearStatus()
        rowList.repaint()
    }

    private fun findMatch(backward: Boolean) {
        if (!searchBar.isVisible) {
            showSearch()
        }
        if (searchDirty) {
            executeSearch(backward)
        } else {
            currentMatchIndex = advanceMatchIndex(
                currentIndex = currentMatchIndex,
                matchCount = searchOutcome.matches.size,
                backward = backward,
            )
        }
        updateSearchStatusAndSelection()
    }

    private fun executeSearch(backward: Boolean) {
        searchOutcome = searchDisplayRows(resultRows, searchBar.query, searchBar.options)
        matchesByRow = searchOutcome.matches.withIndex().groupBy { indexed ->
            indexed.value.rowIndex
        }
        searchDirty = false
        searchActive = true
        currentMatchIndex = when {
            searchOutcome.matches.isEmpty() -> -1
            backward -> searchOutcome.matches.lastIndex
            else -> 0
        }
    }

    private fun updateSearchStatusAndSelection() {
        searchBar.showStatus(currentMatchIndex, searchOutcome.matches.size, searchOutcome.error)
        rowList.repaint()
        val match: ResultSearchMatch? = searchOutcome.matches.getOrNull(currentMatchIndex)
        if (match != null) {
            revealMatch(match)
        }
    }

    private fun revealMatch(match: ResultSearchMatch) {
        if (match.rowIndex !in resultRows.indices) {
            return
        }
        rowList.selectedIndex = match.rowIndex
        rowList.ensureIndexIsVisible(match.rowIndex)
        val row: DisplayRow = resultRows[match.rowIndex]
        val safeStart: Int = match.start.coerceIn(0, row.text.length)
        val prefix: String = lineLabel(row.lineNumber) + row.text.substring(0, safeStart)
        val x: Int = rowList.getFontMetrics(rowList.font).stringWidth(prefix)
        val rowBounds: Rectangle? = rowList.getCellBounds(match.rowIndex, match.rowIndex)
        if (rowBounds != null) {
            rowList.scrollRectToVisible(Rectangle(x, rowBounds.y, 2, rowBounds.height))
        }
        SwingUtilities.invokeLater {
            if (!project.isDisposed && currentMatchIndex >= 0) {
                rowList.repaint()
            }
        }
    }

    private fun buildQueryBar(): JComponent {
        val bar: JPanel = JPanel(BorderLayout(JBUI.scale(8), 0))
        val input: JPanel = JPanel(BorderLayout(0, JBUI.scale(2)))
        errorLabel.foreground = JBColor.RED
        input.add(queryField, BorderLayout.CENTER)
        input.add(errorLabel, BorderLayout.SOUTH)
        bar.add(input, BorderLayout.CENTER)
        bar.add(updateButton, BorderLayout.EAST)
        return bar
    }
}

private class LogLineRenderer(
    private val matchesByRow: () -> Map<Int, List<IndexedValue<ResultSearchMatch>>>,
    private val currentMatchIndex: () -> Int,
) : ColoredListCellRenderer<DisplayRow>() {
    override fun customizeCellRenderer(
        list: JList<out DisplayRow>,
        value: DisplayRow?,
        index: Int,
        selected: Boolean,
        hasFocus: Boolean,
    ) {
        if (value == null) {
            return
        }
        toolTipText = value.text
        append(lineLabel(value.lineNumber), SimpleTextAttributes.GRAYED_ATTRIBUTES)
        val rowMatches: List<IndexedValue<ResultSearchMatch>> = matchesByRow()[index].orEmpty()
        if (rowMatches.isEmpty()) {
            append(value.text, SimpleTextAttributes(SimpleTextAttributes.STYLE_PLAIN, levelColor(value.level)))
            return
        }

        val normalAttributes: SimpleTextAttributes = SimpleTextAttributes(
            SimpleTextAttributes.STYLE_PLAIN,
            levelColor(value.level),
        )
        var cursor: Int = 0
        for ((matchIndex: Int, match: ResultSearchMatch) in rowMatches) {
            val start: Int = match.start.coerceIn(0, value.text.length)
            val end: Int = match.end.coerceIn(start, value.text.length)
            if (start > cursor) {
                append(value.text.substring(cursor, start), normalAttributes)
            }
            if (end > start) {
                val isCurrent: Boolean = matchIndex == currentMatchIndex()
                val attributes: SimpleTextAttributes = SimpleTextAttributes(
                    SimpleTextAttributes.STYLE_OPAQUE,
                    SEARCH_MATCH_FOREGROUND,
                    if (isCurrent) SEARCH_CURRENT_BACKGROUND else SEARCH_MATCH_BACKGROUND,
                )
                append(value.text.substring(start, end), attributes)
            }
            cursor = end
        }
        if (cursor < value.text.length) {
            append(value.text.substring(cursor), normalAttributes)
        }
    }
}

private fun lineLabel(lineNumber: Int): String {
    return lineNumber.toString().padStart(LINE_NUMBER_WIDTH, ' ') + "  "
}

private fun levelColor(level: LevelLetter): Color {
    return when (level) {
        LevelLetter.V -> VERBOSE_COLOR
        LevelLetter.D -> DEBUG_COLOR
        LevelLetter.I -> INFO_COLOR
        LevelLetter.W -> WARN_COLOR
        LevelLetter.E -> ERROR_COLOR
        LevelLetter.A -> ASSERT_COLOR
    }
}
