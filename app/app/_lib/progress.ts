import type { Project, Task, TaskStatus } from "@/_types";

/** A task's progress follows its status, so moving a task along moves its bar. */
export const TASK_PROGRESS: Record<TaskStatus, number> = { "To Do": 0, "In Progress": 50, "In Review": 85, Completed: 100 };
export const taskProgress = (status: TaskStatus) => TASK_PROGRESS[status] ?? 0;

/** The same tasks with their progress filled in from their status. */
export const withTaskProgress = (tasks: Task[]): Task[] => tasks.map(t => ({ ...t, progress: taskProgress(t.status) }));

/** Where a project with no tasks sits, by stage: moving a card along the board moves its bar. */
export const STAGE_PROGRESS: Record<Project["stage"], number> = { Backlog: 0, "To Do": 10, "In Progress": 50, "In Review": 85, Completed: 100 };

/**
 * A project's progress, worked out live so it moves as work moves:
 * - Completed is always 100%.
 * - With tasks, it is the average of their progress (which follows their status), but a project that has left the
 *   Backlog never shows less than STARTED_FLOOR, so one that is In Progress with all its tasks still To Do is not 0%.
 * - With no tasks, it follows the stage on the board.
 */
export const STARTED_FLOOR = 10;
export function projectProgress(project: Pick<Project, "id" | "stage">, tasks: Pick<Task, "projectId" | "status">[]): number {
  if (project.stage === "Completed") return 100;
  const own = tasks.filter(t => t.projectId === project.id);
  if (own.length === 0) return STAGE_PROGRESS[project.stage] ?? 0;
  const sum = own.reduce((s, t) => s + taskProgress(t.status), 0);
  const average = Math.round(sum / own.length);
  return project.stage === "Backlog" ? average : Math.max(average, STARTED_FLOOR);
}

/** The same projects with their progress filled in from their tasks. */
export const withProgress = (projects: Project[], tasks: Task[]): Project[] => projects.map(p => ({ ...p, progress: projectProgress(p, tasks) }));
