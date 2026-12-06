export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return "";
  const sec = Math.floor(diffMs / 1000);
  if (sec < 45) return "Just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day === 1) return "Yesterday";
  if (day < 7) return `${day}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function getInitials(
  firstName?: string,
  lastName?: string,
  username?: string
): string {
  const clean = (s?: string) => (s || "").replace(/^[@_.\s]+/, "").trim();
  const f = clean(firstName);
  const l = clean(lastName);
  if (f && l) return `${f[0]}${l[0]}`.toUpperCase();
  if (f.length >= 2) return f.slice(0, 2).toUpperCase();
  const u = clean(username);
  if (u.length >= 2) return u.slice(0, 2).toUpperCase();
  return (f[0] || u[0] || "U").toUpperCase();
}
