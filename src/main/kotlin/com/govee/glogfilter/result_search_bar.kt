package com.govee.glogfilter

import com.intellij.icons.AllIcons
import com.intellij.ui.JBColor
import com.intellij.ui.SearchTextField
import com.intellij.ui.components.JBLabel
import com.intellij.util.ui.JBUI
import java.awt.BorderLayout
import java.awt.Dimension
import java.awt.FlowLayout
import java.awt.event.ActionEvent
import java.awt.event.KeyAdapter
import java.awt.event.KeyEvent
import javax.swing.Icon
import javax.swing.JButton
import javax.swing.JComponent
import javax.swing.JPanel
import javax.swing.JToggleButton
import javax.swing.SwingConstants
import javax.swing.event.DocumentEvent
import javax.swing.event.DocumentListener

internal class ResultSearchBar(
    private val onFind: (backward: Boolean) -> Unit,
    private val onQueryChanged: () -> Unit,
    private val onClose: () -> Unit,
) : JPanel(BorderLayout()) {
    private val searchField: SearchTextField = SearchTextField(false)
    private val matchCaseButton: JToggleButton = createToggleButton(
        icon = AllIcons.Actions.MatchCase,
        selectedIcon = AllIcons.Actions.MatchCaseSelected,
        tooltip = "区分大小写",
    )
    private val wholeWordsButton: JToggleButton = createToggleButton(
        icon = AllIcons.Actions.Words,
        selectedIcon = AllIcons.Actions.WordsSelected,
        tooltip = "全词匹配",
    )
    private val regexButton: JToggleButton = createToggleButton(
        icon = AllIcons.Actions.Regex,
        selectedIcon = AllIcons.Actions.RegexSelected,
        tooltip = "正则表达式",
    )
    private val matchCountLabel: JBLabel = JBLabel("", SwingConstants.CENTER)

    val query: String
        get() = searchField.text

    val options: ResultSearchOptions
        get() = ResultSearchOptions(
            matchCase = matchCaseButton.isSelected,
            wholeWords = wholeWordsButton.isSelected,
            regex = regexButton.isSelected,
        )

    init {
        border = JBUI.Borders.empty(0, 0, JBUI.scale(3), 0)
        isVisible = false
        add(buildControls(), BorderLayout.WEST)
        wireEvents()
    }

    fun focusAndSelect() {
        isVisible = true
        revalidate()
        searchField.requestFocusInWindow()
        searchField.selectText()
    }

    fun clearStatus() {
        matchCountLabel.text = ""
        matchCountLabel.foreground = JBColor.GRAY
        matchCountLabel.toolTipText = null
        searchField.textEditor.toolTipText = null
    }

    fun showStatus(currentIndex: Int, matchCount: Int, error: String?) {
        if (error != null) {
            matchCountLabel.text = "正则无效"
            matchCountLabel.foreground = JBColor.RED
            matchCountLabel.toolTipText = error
            searchField.textEditor.toolTipText = error
            return
        }

        matchCountLabel.foreground = JBColor.GRAY
        matchCountLabel.toolTipText = null
        searchField.textEditor.toolTipText = null
        matchCountLabel.text = if (matchCount > 0 && currentIndex >= 0) {
            "${currentIndex + 1}/$matchCount"
        } else {
            "0/0"
        }
    }

    private fun buildControls(): JComponent {
        val controls: JPanel = JPanel(FlowLayout(FlowLayout.LEFT, JBUI.scale(3), 0))
        searchField.preferredSize = Dimension(JBUI.scale(340), JBUI.scale(27))
        controls.add(searchField)
        controls.add(createIconButton(AllIcons.Actions.Find, "查找下一个") { onFind(false) })
        controls.add(matchCaseButton)
        controls.add(wholeWordsButton)
        controls.add(regexButton)
        matchCountLabel.preferredSize = Dimension(JBUI.scale(58), JBUI.scale(24))
        controls.add(matchCountLabel)
        controls.add(createIconButton(AllIcons.Actions.PreviousOccurence, "上一个匹配 (Shift+Enter)") {
            onFind(true)
        })
        controls.add(createIconButton(AllIcons.Actions.NextOccurence, "下一个匹配 (Enter)") {
            onFind(false)
        })
        controls.add(createIconButton(AllIcons.Actions.Close, "关闭查找栏 (Esc)", onClose))
        return controls
    }

    private fun wireEvents() {
        searchField.addDocumentListener(object : DocumentListener {
            override fun insertUpdate(event: DocumentEvent) = onQueryChanged()
            override fun removeUpdate(event: DocumentEvent) = onQueryChanged()
            override fun changedUpdate(event: DocumentEvent) = onQueryChanged()
        })
        searchField.textEditor.addActionListener { event: ActionEvent ->
            onFind(event.modifiers and ActionEvent.SHIFT_MASK != 0)
        }
        searchField.textEditor.addKeyListener(object : KeyAdapter() {
            override fun keyPressed(event: KeyEvent) {
                if (event.keyCode == KeyEvent.VK_ESCAPE) {
                    event.consume()
                    onClose()
                }
            }
        })
        val optionListener = { onQueryChanged() }
        matchCaseButton.addItemListener { optionListener() }
        wholeWordsButton.addItemListener { optionListener() }
        regexButton.addItemListener { optionListener() }
    }

    private fun createToggleButton(icon: Icon, selectedIcon: Icon, tooltip: String): JToggleButton {
        return JToggleButton(icon).apply {
            this.selectedIcon = selectedIcon
            this.toolTipText = tooltip
            isFocusPainted = false
            isBorderPainted = false
            isContentAreaFilled = false
            isOpaque = false
        }
    }

    private fun createIconButton(icon: Icon, tooltip: String, action: () -> Unit): JButton {
        return JButton(icon).apply {
            toolTipText = tooltip
            isFocusPainted = false
            isBorderPainted = false
            isContentAreaFilled = false
            isOpaque = false
            addActionListener { action() }
        }
    }
}
