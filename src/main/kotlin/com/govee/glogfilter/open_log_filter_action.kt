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

private const val LOG_EXTENSION: String = "log"
private const val ENCRYPTED_EXTENSION: String = "logcompr"
private const val DIALOG_TITLE: String = "GLog"

class OpenLogFilterAction : AnAction(), DumbAware {
    override fun getActionUpdateThread(): ActionUpdateThread {
        return ActionUpdateThread.BGT
    }

    override fun update(event: AnActionEvent) {
        val project: Project? = event.project
        val isEditorPopup: Boolean = event.place == ActionPlaces.EDITOR_POPUP
        val file: VirtualFile? = event.getData(CommonDataKeys.VIRTUAL_FILE)
        val isLog: Boolean = file != null && isPlainLog(file)
        event.presentation.isEnabled = project != null
        if (isEditorPopup) {
            event.presentation.isVisible = isLog
        }
    }

    override fun actionPerformed(event: AnActionEvent) {
        val project: Project = event.project ?: return
        val direct: VirtualFile? = event.getData(CommonDataKeys.VIRTUAL_FILE)
        if (direct != null && isEncryptedLog(direct)) {
            Messages.showWarningDialog(project, "加密日志不能过滤，请打开明文 .log", DIALOG_TITLE)
            return
        }
        val file: VirtualFile? = resolvePlainLog(direct, project)
        if (file == null) {
            Messages.showWarningDialog(project, "请先打开一个明文 .log 文件", DIALOG_TITLE)
            return
        }
        val toolWindow: ToolWindow = ToolWindowManager.getInstance(project).getToolWindow(TOOL_WINDOW_ID) ?: return
        toolWindow.activate({
            LogFilterCoordinator.open(project, file)
        }, true)
    }
}

internal fun isPlainLog(file: VirtualFile): Boolean {
    return file.extension.equals(LOG_EXTENSION, ignoreCase = true)
}

internal fun findPlainLog(project: Project): VirtualFile? {
    val files: Array<VirtualFile> = FileEditorManager.getInstance(project).selectedFiles
    return files.firstOrNull { file: VirtualFile -> isPlainLog(file) }
}

private fun isEncryptedLog(file: VirtualFile): Boolean {
    return file.extension.equals(ENCRYPTED_EXTENSION, ignoreCase = true)
}

private fun resolvePlainLog(direct: VirtualFile?, project: Project): VirtualFile? {
    if (direct != null && isPlainLog(direct)) {
        return direct
    }
    return findPlainLog(project)
}
