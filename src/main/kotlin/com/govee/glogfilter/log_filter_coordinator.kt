package com.govee.glogfilter

import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile

internal object LogFilterCoordinator {
    private val panels: MutableMap<Project, LogFilterPanel> = mutableMapOf()
    private val pendingFiles: MutableMap<Project, VirtualFile> = mutableMapOf()

    fun register(project: Project, panel: LogFilterPanel) {
        panels[project] = panel
        val pending: VirtualFile? = pendingFiles.remove(project)
        if (pending != null) {
            panel.load(pending)
            return
        }
        val selected: VirtualFile? = findSupportedLog(project)
        if (selected != null) {
            panel.load(selected)
        }
    }

    fun unregister(project: Project) {
        panels.remove(project)
        pendingFiles.remove(project)
    }

    fun open(project: Project, file: VirtualFile) {
        val panel: LogFilterPanel? = panels[project]
        if (panel == null) {
            pendingFiles[project] = file
            return
        }
        panel.load(file)
    }
}
