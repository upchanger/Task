import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import {
  Filter,
  Kanban,
  LayoutList,
  Plus,
  Settings2,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {
  addProjectMember,
  deleteProjectById,
  removeProjectMember,
  subscribeProject,
  subscribeProjectMembers,
  updateProject,
  updateProjectMemberRole,
} from '@/services/firestore/projectService';
import { subscribeProjectTasks } from '@/services/firestore/taskService';
import { subscribeWorkspaceMembers } from '@/services/firestore/workspaceService';
import { useAuthStore } from '@/stores/authStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useUIStore } from '@/stores/uiStore';
import { normalizeProjectRole, resolvePermissions } from '@/utils/permissions';
import { getReadableErrorMessage } from '@/utils/errors';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Input';
import { KanbanBoard } from '@/features/tasks/KanbanBoard';
import { CreateTaskDialog } from '@/features/tasks/CreateTaskDialog';
import { TaskDetailDrawer } from '@/features/tasks/TaskDetailDrawer';
import { toast } from '@/components/shared/Toast';
import type {
  Project,
  ProjectMember,
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
  TaskItem,
  TaskPriority,
  WorkspaceMember,
} from '@/types/domain';

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const { activeWorkspaceId, getActiveRole } = useWorkspaceStore();
  const searchQuery = useUIStore((s) => s.searchQuery);

  const [project, setProject] = React.useState<Project | null>(null);
  const [tasks, setTasks] = React.useState<TaskItem[]>([]);
  const [members, setMembers] = React.useState<WorkspaceMember[]>([]);
  const [projectMembers, setProjectMembers] = React.useState<ProjectMember[]>([]);
  const [selectedNewMemberId, setSelectedNewMemberId] = React.useState('');
  const [selectedNewMemberRole, setSelectedNewMemberRole] =
    React.useState<ProjectRole>('team_member');
  const [descDraft, setDescDraft] = React.useState('');
  const [savingOverview, setSavingOverview] = React.useState(false);
  const [view, setView] = React.useState<'board' | 'list' | 'overview'>('board');
  const [priorityFilter, setPriorityFilter] = React.useState<TaskPriority | 'all'>('all');
  const [assigneeFilter, setAssigneeFilter] = React.useState<string>('all');
  const [sortBy, setSortBy] = React.useState<'order' | 'dueDate' | 'priority'>('order');
  const [createTaskOpen, setCreateTaskOpen] = React.useState(false);
  const [createTaskStatus, setCreateTaskStatus] = React.useState('todo');
  const [selectedTaskId, setSelectedTaskId] = React.useState<string | null>(null);

  const role = getActiveRole();
  const myProjectMember = projectMembers.find((pm) => pm.userId === firebaseUser?.uid);
  const perms = resolvePermissions({
    userId: firebaseUser?.uid,
    workspaceRole: role,
    projectRole: myProjectMember?.role ?? null,
    projectVisibility: project?.visibility ?? null,
  });

  React.useEffect(() => {
    if (!activeWorkspaceId || !projectId) return;
    const u1 = subscribeProject(activeWorkspaceId, projectId, (p) => {
      setProject(p);
      if (p) setDescDraft(p.description ?? '');
    });
    const u2 = subscribeProjectTasks(activeWorkspaceId, projectId, setTasks);
    const u3 = subscribeWorkspaceMembers(activeWorkspaceId, setMembers);
    const u4 = subscribeProjectMembers(activeWorkspaceId, projectId, setProjectMembers);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [activeWorkspaceId, projectId]);

  const filteredTasks = React.useMemo(() => {
    const priorityRank: Record<TaskPriority, number> = {
      urgent: 0,
      high: 1,
      medium: 2,
      low: 3,
    };
    return tasks
      .filter((t) => {
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (assigneeFilter !== 'all' && !t.assigneeIds.includes(assigneeFilter)) return false;
        if (
          searchQuery &&
          !t.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
          !(t.description ?? '').toLowerCase().includes(searchQuery.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'priority') return priorityRank[a.priority] - priorityRank[b.priority];
        if (sortBy === 'dueDate') {
          const da = a.dueDate?.toMillis() ?? Number.MAX_SAFE_INTEGER;
          const db = b.dueDate?.toMillis() ?? Number.MAX_SAFE_INTEGER;
          return da - db;
        }
        return a.order - b.order;
      });
  }, [tasks, priorityFilter, assigneeFilter, searchQuery, sortBy]);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;

  if (!activeWorkspaceId || !project) {
    return (
      <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
        Loading project...
      </div>
    );
  }

  if (!perms.canViewProject) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h2 className="font-display text-lg font-semibold">Private project</h2>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          You do not have access to this private project. Ask a Workspace Owner, Admin, or Project
          Lead to invite you.
        </p>
      </div>
    );
  }

  const handleOpenCreateTask = (statusId: string) => {
    if (!perms.canCreateTask) return;
    setCreateTaskStatus(statusId);
    setCreateTaskOpen(true);
  };

  const handleDeleteProject = async () => {
    if (!perms.canDeleteProject) return;
    if (!window.confirm(`Delete "${project.name}" and all its tasks?`)) return;
    try {
      await deleteProjectById(activeWorkspaceId, project.id);
      toast.success('Project deleted');
      navigate('/projects');
    } catch (err) {
      toast.error('Could not delete project', getReadableErrorMessage(err));
    }
  };

  const leads = projectMembers.filter((pm) => normalizeProjectRole(pm.role) === 'lead');
  const teamMembers = projectMembers.filter(
    (pm) => normalizeProjectRole(pm.role) === 'team_member',
  );
  const viewers = projectMembers.filter((pm) => normalizeProjectRole(pm.role) === 'viewer');

  // Project roles are assigned exclusively to workspace Members (Owner/Admin have automatic access)
  const eligibleWorkspaceMembers = members.filter(
    (m) => m.role === 'member' && !projectMembers.some((pm) => pm.userId === m.userId),
  );

  const renderProjectMemberGroup = (title: string, group: ProjectMember[]) => (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-[var(--text-secondary)]">
        {title} ({group.length})
      </p>
      {group.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">None assigned.</p>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] px-3">
          {group.map((pm) => {
            const normRole = normalizeProjectRole(pm.role) ?? 'viewer';
            const isLastLead = normRole === 'lead' && leads.length <= 1;
            const canChangeRole =
              perms.canManageProjectMembers &&
              !(normRole === 'lead' && !perms.canAssignProjectRole('lead')) &&
              !isLastLead;
            const canRemove = perms.canRemoveProjectMember(normRole, leads.length);

            return (
              <div
                key={pm.userId}
                className="flex items-center justify-between gap-2 py-2 first:pt-2 last:pb-2"
              >
                <div className="flex items-center gap-2">
                  <Avatar src={pm.photoURL} name={pm.displayName} size="xs" />
                  <span className="text-xs font-medium">{pm.displayName}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {canChangeRole ? (
                    <select
                      value={normRole}
                      onChange={async (e) => {
                        try {
                          await updateProjectMemberRole(
                            activeWorkspaceId,
                            project.id,
                            pm.userId,
                            e.target.value as ProjectRole,
                          );
                          toast.success('Project role updated');
                        } catch (err) {
                          toast.error('Update failed', getReadableErrorMessage(err));
                        }
                      }}
                      className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                    >
                      {perms.canAssignProjectRole('lead') && <option value="lead">Lead</option>}
                      <option value="team_member">Team Member</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  ) : (
                    <Badge variant="neutral" className="capitalize">
                      {normRole.replace('_', ' ')}
                    </Badge>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      title={`Remove ${pm.displayName} from project`}
                      onClick={async () => {
                        try {
                          await removeProjectMember(activeWorkspaceId, project.id, pm.userId);
                          toast.success('Removed from project', 'Assigned tasks were unassigned.');
                        } catch (err) {
                          toast.error('Remove failed', getReadableErrorMessage(err));
                        }
                      }}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--accent-coral)] cursor-pointer"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Project Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="h-4 w-4 rounded-md" style={{ backgroundColor: project.color }} />
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
              {project.name}
            </h1>
            {project.description && (
              <p className="text-xs text-[var(--text-secondary)] line-clamp-1">
                {project.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden -space-x-1.5 sm:flex">
            {members.slice(0, 5).map((m) => (
              <Avatar
                key={m.userId}
                src={m.photoURL}
                name={m.displayName}
                size="sm"
                className="ring-2 ring-[var(--bg-canvas)]"
              />
            ))}
          </div>
          {perms.canCreateTask && (
            <Button
              variant="dark"
              onClick={() => handleOpenCreateTask(project.statuses[0]?.id ?? 'todo')}
            >
              <Plus className="h-4 w-4" />
              Create Task
            </Button>
          )}
        </div>
      </div>

      {/* View tabs & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView('board')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              view === 'board'
                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            <Kanban className="h-3.5 w-3.5" />
            Board
          </button>
          <button
            type="button"
            onClick={() => setView('list')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              view === 'list'
                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            <LayoutList className="h-3.5 w-3.5" />
            List
          </button>
          <button
            type="button"
            onClick={() => setView('overview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              view === 'overview'
                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Overview
          </button>
        </div>

        {view !== 'overview' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
              <Filter className="h-3.5 w-3.5" />
              Filter:
            </span>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | 'all')}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
            >
              <option value="all">All priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
            >
              <option value="all">All assignees</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'order' | 'dueDate' | 'priority')}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
            >
              <option value="order">Sort: Manual</option>
              <option value="dueDate">Sort: Due date</option>
              <option value="priority">Sort: Priority</option>
            </select>
          </div>
        )}
      </div>

      {/* Views */}
      {view === 'board' && (
        <KanbanBoard
          workspaceId={activeWorkspaceId}
          projectId={project.id}
          statuses={project.statuses}
          tasks={filteredTasks}
          canMoveTask={perms.canMoveTask}
          canCreateTasks={perms.canCreateTask}
          onAddTask={handleOpenCreateTask}
          onSelectTask={(t) => setSelectedTaskId(t.id)}
        />
      )}

      {view === 'list' && (
        <Card>
          <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
            {filteredTasks.length === 0 ? (
              <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
                No tasks match your filters.
              </div>
            ) : (
              filteredTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTaskId(t.id)}
                  className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-[var(--bg-surface-muted)]/60 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.title}</p>
                    <p className="text-xs text-[var(--text-muted)] capitalize">
                      {t.status.replace('_', ' ')} • {t.priority}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {t.dueDate && (
                      <span className="text-xs text-[var(--text-secondary)]">
                        {format(t.dueDate.toDate(), 'MMM d')}
                      </span>
                    )}
                    <div className="flex -space-x-1.5">
                      {t.assigneeSummaries.slice(0, 3).map((a) => (
                        <Avatar key={a.uid} src={a.photoURL} name={a.displayName} size="xs" />
                      ))}
                    </div>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {view === 'overview' &&
        (() => {
          const total = tasks.length || project.taskCount;
          const done =
            tasks.length > 0
              ? tasks.filter((t) => t.status === 'completed').length
              : project.completedTaskCount;
          const pct = total > 0 ? Math.round((done / total) * 100) : 0;

          return (
            <div className="grid gap-5 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Project Summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Your access</span>
                    <Badge variant="neutral" className="capitalize">
                      {perms.effectiveProjectRole.replace('_', ' ')}
                    </Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Status</span>
                    <Badge variant="primary">{project.status.replace('_', ' ')}</Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Tasks completed</span>
                    <span className="font-semibold">
                      {done} / {total} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: pct === 100 ? 'var(--accent-sage)' : project.color,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Visibility</span>
                    {perms.canEditProjectSettings ? (
                      <select
                        value={project.visibility}
                        onChange={(e) =>
                          updateProject(activeWorkspaceId, project.id, {
                            visibility: e.target.value as ProjectVisibility,
                          })
                        }
                        className="h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                      >
                        <option value="workspace">Public (all workspace members)</option>
                        <option value="private">Private (invited only)</option>
                      </select>
                    ) : (
                      <span className="text-xs font-medium">
                        {project.visibility === 'workspace' ? 'Public' : 'Private'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Due date</span>
                    {perms.canEditProjectSettings ? (
                      <Input
                        type="date"
                        value={project.deadline ? format(project.deadline.toDate(), 'yyyy-MM-dd') : ''}
                        onChange={async (e) => {
                          try {
                            await updateProject(activeWorkspaceId, project.id, {
                              deadline: e.target.value || null,
                            });
                            toast.success('Project due date updated');
                          } catch (err) {
                            toast.error('Update failed', getReadableErrorMessage(err));
                          }
                        }}
                        className="h-7 w-auto text-xs"
                      />
                    ) : (
                      <span className="text-xs font-medium">
                        {project.deadline
                          ? format(project.deadline.toDate(), 'MMM d, yyyy')
                          : 'No due date'}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <span className="block text-[var(--text-secondary)]">Description</span>
                    {perms.canEditProjectSettings ? (
                      <div className="space-y-2">
                        <Textarea
                          value={descDraft}
                          onChange={(e) => setDescDraft(e.target.value)}
                          placeholder="Add project goals, scope, or notes..."
                          className="min-h-[76px] text-xs"
                        />
                        {descDraft.trim() !== (project.description ?? '').trim() && (
                          <Button
                            size="sm"
                            isLoading={savingOverview}
                            onClick={async () => {
                              setSavingOverview(true);
                              try {
                                await updateProject(activeWorkspaceId, project.id, {
                                  description: descDraft,
                                });
                                toast.success('Project description updated');
                              } catch (err) {
                                toast.error('Update failed', getReadableErrorMessage(err));
                              } finally {
                                setSavingOverview(false);
                              }
                            }}
                          >
                            Save description
                          </Button>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
                        {project.description || 'No description provided.'}
                      </p>
                    )}
                  </div>
                  {(perms.canEditProjectSettings || perms.canDeleteProject) && (
                    <div className="flex items-center gap-2 pt-3">
                      {perms.canEditProjectSettings && (
                        <select
                          value={project.status}
                          onChange={(e) =>
                            updateProject(activeWorkspaceId, project.id, {
                              status: e.target.value as ProjectStatus,
                            })
                          }
                          className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
                        >
                          <option value="active">Active</option>
                          <option value="on_hold">On Hold</option>
                          <option value="completed">Completed</option>
                          <option value="archived">Archived</option>
                        </select>
                      )}
                      {perms.canDeleteProject && (
                        <Button size="sm" variant="destructive" onClick={handleDeleteProject}>
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete project
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Project Access & Members</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Workspace Owners and Admins automatically have full access. Project roles are
                    assigned to workspace Members below.
                  </p>

                  {perms.canManageProjectMembers && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedNewMemberId}
                        onChange={(e) => setSelectedNewMemberId(e.target.value)}
                        className="h-8 min-w-[160px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
                      >
                        <option value="">Select workspace member...</option>
                        {eligibleWorkspaceMembers.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.displayName} ({m.email})
                          </option>
                        ))}
                      </select>
                      <select
                        value={selectedNewMemberRole}
                        onChange={(e) => setSelectedNewMemberRole(e.target.value as ProjectRole)}
                        className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                      >
                        <option value="team_member">Team Member</option>
                        <option value="viewer">Viewer</option>
                        {perms.canAssignProjectRole('lead') && <option value="lead">Lead</option>}
                      </select>
                      <Button
                        size="sm"
                        disabled={!selectedNewMemberId}
                        onClick={async () => {
                          const target = members.find((m) => m.userId === selectedNewMemberId);
                          if (!target) return;
                          try {
                            await addProjectMember(
                              activeWorkspaceId,
                              project.id,
                              target,
                              selectedNewMemberRole,
                            );
                            setSelectedNewMemberId('');
                            toast.success('Added to project', `${target.displayName} now has access.`);
                          } catch (err) {
                            toast.error('Could not add member', getReadableErrorMessage(err));
                          }
                        }}
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Add
                      </Button>
                    </div>
                  )}

                  <div className="space-y-3">
                    {renderProjectMemberGroup('Leads', leads)}
                    {renderProjectMemberGroup('Team Members', teamMembers)}
                    {renderProjectMemberGroup('Viewers', viewers)}
                  </div>
                </CardContent>
              </Card>
            </div>
          );
        })()}

      <CreateTaskDialog
        open={createTaskOpen}
        onClose={() => setCreateTaskOpen(false)}
        workspaceId={activeWorkspaceId}
        projectId={project.id}
        projectName={project.name}
        defaultStatus={createTaskStatus}
        statuses={project.statuses}
        members={members}
        nextOrder={(tasks.length + 1) * 1000}
        canAssignTasks={perms.canAssignTask}
      />

      <TaskDetailDrawer
        task={selectedTask}
        onClose={() => setSelectedTaskId(null)}
        statuses={project.statuses}
        members={members}
        perms={perms}
      />
    </div>
  );
}
