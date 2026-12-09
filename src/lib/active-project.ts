export const ACTIVE_PROJECT_KEY = "appchat_active_project_id";
export const ACTIVE_PROJECT_EVENT = "appchat:project-changed";

export function getActiveProjectId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACTIVE_PROJECT_KEY) || "";
  } catch {
    return "";
  }
}

export function setActiveProjectId(projectId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (projectId) {
      window.localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
    } else {
      window.localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }
    window.dispatchEvent(
      new CustomEvent(ACTIVE_PROJECT_EVENT, { detail: { projectId } })
    );
  } catch {
    // ignore storage errors
  }
}
