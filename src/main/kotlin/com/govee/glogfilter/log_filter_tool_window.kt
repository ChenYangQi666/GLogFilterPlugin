package com.govee.glogfilter

import com.intellij.openapi.Disposable
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.content.Content
import com.intellij.ui.content.ContentFactory

internal const val TOOL_WINDOW_ID: String = "GLog"

class LogFilterToolWindowFactory : ToolWindowFactory, DumbAware {
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel: LogFilterPanel = LogFilterPanel(project)
        val content: Content = ContentFactory.getInstance().createContent(panel.component, "", false)
        content.isCloseable = false
        toolWindow.contentManager.addContent(content)
        LogFilterCoordinator.register(project, panel)
        Disposer.register(toolWindow.disposable, Disposable {
            LogFilterCoordinator.unregister(project)
        })
    }
}
