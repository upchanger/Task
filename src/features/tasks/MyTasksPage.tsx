import * as React from 'react';
import { Link } from 'react-router-dom';
import { addDays, format, isAfter, isBefore, isPast, isToday, startOfDay } from 'date-fns';
import { Calendar, CheckCircle2, Filter } from 'lucide-react';
import { subscribeMyWorkspaceTasks } from '@/services/firestore/taskService';
import { useAuthStore } from '@/stores/authStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useUIStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent } from '@/components/ui/Card';
import type { Project, TaskItem, TaskPriority } from '@/types/domain';

interface Props {
  projects: Project[];
}

export function MyTasksPage({ projects }: Props) {
  const { firebaseUser } = useAuthStore();
  const { activeWorkspaceId } = useWorkspaceStore();
  const searchQuery = useUIStore((s) => s.searchQuery);
  const [tasks, setTasks] = React.useState<TaskItem[]>([]);
  const [projectFilter, setProjectFilter] = React.useState<string>('all');
  const [dueFilter, setDueFilter] = React.useState<'all' | 'overdue' | 'today' | 'upcoming' | 'none'>(
    'all',
  );
  const [sortBy, setSortBy] = React.useState<'recent' | 'oldest' | 'priority'>('recent');

  React.useEffect(() => {
    if (!activeWorkspaceId || !firebaseUser) return undefined;
    return subscribeMyWorkspaceTasks(activeWorkspaceId, firebaseUser.uid, setTasks);
  }, [activeWorkspaceId, firebaseUser]);

  const accessibleProjectIds = React.useMemo(
    () => new Set(projects.map((p) => p.id)),
    [projects],
  );

  const filtered = React.useMemo(() => {
    if (!activeWorkspaceId || !firebaseUser) return [];
    const priorityRank: Record<TaskPriority, number> = {
      urgent: 0,
      high: 1,
      medium: 2,
      low: 3,
    };
    const todayStart = startOfDay(new Date());
    const next7Days = addDays(todayStart, 7);

    return tasks
      .filter((t) => {
        if (!accessibleProjectIds.has(t.projectId)) return false;
        if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
        if (
          searchQuery &&
          !t.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
          !t.projectName.toLowerCase().includes(searchQuery.toLowerCase())
        ) {
          return false;
        }
        const due = t.dueDate ? t.dueDate.toDate() : null;
        if (dueFilter === 'overdue') {
          return Boolean(due && t.status !== 'completed' && isPast(due) && !isToday(due));
        }
        if (dueFilter === 'today') {
          return Boolean(due && isToday(due));
        }
        if (dueFilter === 'upcoming') {
          return Boolean(due && !isBefore(due, todayStart) && isBefore(due, next7Days));
        }
        if (dueFilter === 'none') {
          return !due;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'priority') return priorityRank[a.priority] - priorityRank[b.priority];
        const ta = a.createdAt?.toMillis() ?? 0;
        const tb = b.createdAt?.toMillis() ?? 0;
        return sortBy === 'recent' ? tb - ta : ta - tb;
      });
  }, [
    activeWorkspaceId,
    firebaseUser,
    tasks,
    accessibleProjectIds,
    projectFilter,
    dueFilter,
    searchQuery,
    sortBy,
  ]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">My Tasks</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            All tasks assigned to you in the active workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <Filter className="h-3.5 w-3.5" />
            Filter:
          </span>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
          >
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={dueFilter}
            onChange={(e) =>
              setDueFilter(e.target.value as 'all' | 'overdue' | 'today' | 'upcoming' | 'none')
            }
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
          >
            <option value="all">All due dates</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="upcoming">Next 7 days</option>
            <option value="none">No due date</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'oldest' | 'priority')}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
          >
            <option value="recent">Sort: Recent</option>
            <option value="oldest">Sort: Oldest</option>
            <option value="priority">Sort: Priority</option>
          </select>
        </div>
      </div>

      <Card>
        <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-center">
              <CheckCircle2 className="mb-2 h-7 w-7 text-[var(--accent-sage)]" />
              <p className="text-sm font-medium">No assigned tasks</p>
              <p className="text-xs text-[var(--text-muted)]">
                Tasks assigned to you across workspace projects will appear here.
              </p>
            </div>
          ) : (
            filtered.map((task) => {
              const due = task.dueDate ? task.dueDate.toDate() : null;
              const overdue =
                due &&
                task.status !== 'completed' &&
                isPast(due) &&
                !isToday(due) &&
                isAfter(new Date(), due);
              return (
                <Link
                  key={task.id}
                  to={`/projects/${task.projectId}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--bg-surface-muted)]/60"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral">{task.projectName}</Badge>
                      <p className="truncate text-sm font-semibold">{task.title}</p>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] capitalize">
                      Status: {task.status.replace('_', ' ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Badge
                      variant={
                        task.priority === 'urgent'
                          ? 'coral'
                          : task.priority === 'high'
                            ? 'primary'
                            : task.priority === 'medium'
                              ? 'amber'
                              : 'neutral'
                      }
                    >
                      {task.priority}
                    </Badge>
                    {due && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs ${
                          overdue
                            ? 'font-semibold text-[var(--accent-coral)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        {format(due, 'MMM d')}
                      </span>
                    )}
                  </div>
                </Link>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
