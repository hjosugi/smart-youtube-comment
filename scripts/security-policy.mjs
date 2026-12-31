const allowedLifecyclePackages = new Set(["esbuild", "fsevents", "sharp", "workerd"])

export function packageNameFromLockPath(path) {
  const marker = "node_modules/"
  const index = path.lastIndexOf(marker)
  if (index === -1) return ""

  const segments = path.slice(index + marker.length).split("/")
  return segments[0]?.startsWith("@") ? segments.slice(0, 2).join("/") : (segments[0] ?? "")
}

export function lifecycleScriptPolicy(path, metadata) {
  if (!metadata?.hasInstallScript) return "none"

  // A reviewed development tool leaves nothing to act on, so it is not a warning.
  const packageName = packageNameFromLockPath(path)
  if (metadata.dev && allowedLifecyclePackages.has(packageName)) return "none"

  return metadata.optional ? "warn" : "fail"
}
