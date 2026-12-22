import type { Project, Task } from "@/_types";

/**
 * A project's progress, worked out from its tasks so it moves as work is done:
 * the average of its tasks' progress, with a Completed task counting as 100%.
 * A project with no tasks is 100% once it is Completed and 0% until then.
 */
export function projectProgress(project: Pick<Project, "id" | "stage">, tasks: Pick<Task, "projectId" | "status" | "progress">[]): number {
  const own = tasks.filter(t => t.projectId === project.id);
  if (own.length === 0) return project.stage === "Completed" ? 100 : 0;
  const sum = own.reduce((s, t) => s + (t.status === "Completed" ? 100 : Math.min(100, Math.max(0, Number(t.progress) || 0))), 0);
  return Math.round(sum / own.length);
}

/** The same projects with their progress filled in from their tasks. */
export const withProgress = (projects: Project[], tasks: Task[]): Project[] => projects.map(p => ({ ...p, progress: projectProgress(p, tasks) }));
