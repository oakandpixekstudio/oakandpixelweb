import type { Project, Task } from "@/_types";

/** Where a project with no tasks sits, by stage: moving a card along the board moves its bar. */
export const STAGE_PROGRESS: Record<Project["stage"], number> = { Backlog: 0, "To Do": 10, "In Progress": 50, "In Review": 85, Completed: 100 };

/**
 * A project's progress, worked out live so it moves as work moves:
 * - Completed is always 100%.
 * - With tasks, it is the average of their progress (a Completed task counts as 100%).
 * - With no tasks, it follows the stage on the board.
 */
export function projectProgress(project: Pick<Project, "id" | "stage">, tasks: Pick<Task, "projectId" | "status" | "progress">[]): number {
  if (project.stage === "Completed") return 100;
  const own = tasks.filter(t => t.projectId === project.id);
  if (own.length === 0) return STAGE_PROGRESS[project.stage] ?? 0;
  const sum = own.reduce((s, t) => s + (t.status === "Completed" ? 100 : Math.min(100, Math.max(0, Number(t.progress) || 0))), 0);
  return Math.round(sum / own.length);
}

/** The same projects with their progress filled in from their tasks. */
export const withProgress = (projects: Project[], tasks: Task[]): Project[] => projects.map(p => ({ ...p, progress: projectProgress(p, tasks) }));
