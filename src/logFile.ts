const SUPPORTED_EXTENSIONS: readonly string[] = ["log", "logcompr"];

export function isSupportedLogExtension(extension: string | null | undefined): boolean {
  if (!extension) {
    return false;
  }
  const normalized: string = extension.replace(/^\./, "").toLowerCase();
  return SUPPORTED_EXTENSIONS.includes(normalized);
}

export function isSupportedLogFileName(fileName: string): boolean {
  const lower: string = fileName.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((extension: string) => lower.endsWith(`.${extension}`));
}
