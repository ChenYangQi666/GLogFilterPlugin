plugins {
    id("java")
    id("org.jetbrains.kotlin.jvm") version "2.4.21"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

group = "com.govee"
version = "0.2.2"

kotlin {
    jvmToolchain(25)
}

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    intellijPlatform {
        local(androidStudioDirectory())
    }
    testImplementation(kotlin("test-junit5"))
}

intellijPlatform {
    pluginConfiguration {
        ideaVersion {
            sinceBuild = "262"
            untilBuild = "263.*"
        }
    }
}

tasks.named<org.gradle.api.tasks.testing.Test>("test") {
    useJUnitPlatform()
}

fun androidStudioDirectory(): java.io.File {
    val configured: String = providers.gradleProperty("androidStudioPath").orElse("/Applications/Android Studio.app").get()
    val directory: java.io.File = file(configured)
    if (!directory.exists()) {
        throw GradleException("找不到 Android Studio：$configured。请在 gradle.properties 里修改 androidStudioPath。")
    }
    return directory
}
