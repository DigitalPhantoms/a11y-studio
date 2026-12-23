/**
 * Where to go after signing in: only a path on this site, so a crafted link
 * can't send someone to another site (an open redirect).
 */
export function safeReturnPath(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  try {
    // Resolve against a placeholder origin: anything that leaves it is refused.
    const url = new URL(value, "https://app.invalid");
    return url.origin === "https://app.invalid" ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}
