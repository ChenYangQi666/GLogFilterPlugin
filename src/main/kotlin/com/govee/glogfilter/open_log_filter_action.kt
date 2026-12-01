package com.govee.glogfilter

import com.intellij.openapi.actionSystem.ActionPlaces
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowManager

private val SUPPORTED_LOG_EXTENSIONS: Set<String> = setOf("log", "logcompr")
private const val DIALOG_TITLE: String = "GLog"

class OpenLogFilterAction : AnAction(), DumbAware {
    override fun getActionUpdateThread(): ActionUpdateThread {
        return ActionUpdateThread.BGT
    }

    override fun update(event: AnActionEvent) {
        val project: Project? = event.project
        val isEditorPopup: Boolean = event.place == ActionPlaces.EDITOR_POPUP
        val file: VirtualFile? = event.getData(CommonDataKeys.VIRTUAL_FILE)
        val isLog: Boolean = file != null && isSupportedLog(file)
        event.presentation.isEnabled = project != null
        if (isEditorPopup) {
            event.presentation.isVisible = isLog
        }
    }

    override fun actionPerformed(event: AnActionEvent) {
        val project: Project = event.project ?: return
        val direct: VirtualFile? = event.getData(CommonDataKeys.VIRTUAL_FILE)
        val file: VirtualFile? = resolveSupportedLog(direct, project)
        if (file == null) {
            Messages.showWarningDialog(project, "请先打开一个 .log 或 .logcompr 文件", DIALOG_TITLE)
            return
        }
        val toolWindow: ToolWindow = ToolWindowManager.getInstance(project).getToolWindow(TOOL_WINDOW_ID) ?: return
        toolWindow.activate({
            LogFilterCoordinator.open(project, file)
        }, true)
    }
}

internal fun isSupportedLogExtension(extension: String?): Boolean {
    return SUPPORTED_LOG_EXTENSIONS.any { supported: String -> supported.equals(extension, ignoreCase = true) }
}

internal fun isSupportedLog(file: VirtualFile): Boolean {
    return isSupportedLogExtension(file.extension)
}

internal fun findSupportedLog(project: Project): VirtualFile? {
    val files: Array<VirtualFile> = FileEditorManager.getInstance(project).selectedFiles
    return files.firstOrNull { file: VirtualFile -> isSupportedLog(file) }
}

private fun resolveSupportedLog(direct: VirtualFile?, project: Project): VirtualFile? {
    if (direct != null && isSupportedLog(direct)) {
        return direct
    }
    return findSupportedLog(project)
}
