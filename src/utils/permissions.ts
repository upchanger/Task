import type {
  LegacyProjectRole,
  ProjectRole,
  ProjectVisibility,
  TaskItem,
  WorkspaceRole,
} from '@/types/domain';

export type EffectiveProjectRole = 'owner' | 'admin' | 'lead' | 'team_member' | 'viewer' | 'none';

/** Normalize legacy 'editor' project role to 'team_member'. */
export function normalizeProjectRole(role?: LegacyProjectRole | string | null): ProjectRole | null {
  if (!role) return null;
  if (role === 'editor' || role === 'team_member') return 'team_member';
  if (role === 'lead' || role === 'viewer') return role;
  return null;
}

export interface PermissionContext {
  userId?: string | null;
  workspaceRole?: WorkspaceRole | null;
  projectRole?: LegacyProjectRole | string | null;
  projectVisibility?: ProjectVisibility | null;
}

export interface ResolvedPermissions {
  effectiveProjectRole: EffectiveProjectRole;
  // Workspace-level
  canEditWorkspaceSettings: boolean;
  canDeleteWorkspace: boolean;
  canInviteWorkspaceMembers: boolean;
  canInviteWorkspaceAdmin: boolean;
  canChangeWorkspaceRoles: boolean;
  canRemoveWorkspaceMember: (targetRole: WorkspaceRole, ownerCount: number, targetUserId: string) => boolean;
  canCreateProject: boolean;
  canDeleteProject: boolean;
  canEditProjectSettings: boolean;
  // Project-level
  canViewProject: boolean;
  canManageProjectMembers: boolean;
  canAssignProjectRole: (role: ProjectRole) => boolean;
  canRemoveProjectMember: (targetRole: ProjectRole, leadCount: number) => boolean;
  // Task-level
  canCreateTask: boolean;
  canDeleteTask: boolean;
  canEditAllTasks: boolean;
  canAssignTask: boolean;
  canComment: boolean;
  canEditTask: (task: Pick<TaskItem, 'assigneeIds'>) => boolean;
  canMoveTask: (task: Pick<TaskItem, 'assigneeIds'>) => boolean;
}

/**
 * Centralized RBAC permission resolver used across all frontend components.
 * Mirrors backend Firestore Security Rules and Cloud Functions.
 */
export function resolvePermissions(ctx: PermissionContext): ResolvedPermissions {
  const { userId, workspaceRole, projectVisibility } = ctx;
  const normalizedProjectRole = normalizeProjectRole(ctx.projectRole);

  const isWsOwner = workspaceRole === 'owner';
  const isWsAdmin = workspaceRole === 'admin';
  const isWsAdminOrOwner = isWsOwner || isWsAdmin;

  let effectiveProjectRole: EffectiveProjectRole = 'none';
  if (isWsOwner) {
    effectiveProjectRole = 'owner';
  } else if (isWsAdmin) {
    effectiveProjectRole = 'admin';
  } else if (workspaceRole === 'member') {
    if (normalizedProjectRole) {
      effectiveProjectRole = normalizedProjectRole;
    } else if (projectVisibility === 'workspace') {
      // Unassigned workspace Members automatically behave as Viewers on public projects
      effectiveProjectRole = 'viewer';
    }
  }

  const isLead = effectiveProjectRole === 'lead';
  const isTeamMember = effectiveProjectRole === 'team_member';
  const canEditAllTasks = isWsAdminOrOwner || isLead;

  return {
    effectiveProjectRole,

    // Workspace-level
    canEditWorkspaceSettings: isWsOwner,
    canDeleteWorkspace: isWsOwner,
    canInviteWorkspaceMembers: isWsAdminOrOwner,
    canInviteWorkspaceAdmin: isWsOwner,
    canChangeWorkspaceRoles: isWsOwner,
    canRemoveWorkspaceMember: (targetRole, ownerCount, targetUserId) => {
      if (isWsOwner) {
        if (targetRole === 'owner' && ownerCount <= 1) return false;
        if (targetUserId === userId && targetRole === 'owner' && ownerCount <= 1) return false;
        return true;
      }
      if (isWsAdmin) {
        return targetRole === 'member';
      }
      return false;
    },
    canCreateProject: isWsAdminOrOwner,
    canDeleteProject: isWsAdminOrOwner,
    canEditProjectSettings: isWsAdminOrOwner,

    // Project-level
    canViewProject: effectiveProjectRole !== 'none',
    canManageProjectMembers: isWsAdminOrOwner || isLead,
    canAssignProjectRole: (role) => {
      if (isWsAdminOrOwner) return true;
      if (isLead) return role === 'team_member' || role === 'viewer';
      return false;
    },
    canRemoveProjectMember: (targetRole, leadCount) => {
      if (targetRole === 'lead' && leadCount <= 1) return false;
      if (isWsAdminOrOwner) return true;
      if (isLead) return targetRole === 'team_member' || targetRole === 'viewer';
      return false;
    },

    // Task-level
    canCreateTask: canEditAllTasks,
    canDeleteTask: canEditAllTasks,
    canEditAllTasks,
    canAssignTask: canEditAllTasks,
    canComment: isWsAdminOrOwner || isLead || isTeamMember,
    canEditTask: (task) =>
      canEditAllTasks || (isTeamMember && Boolean(userId) && task.assigneeIds.includes(userId!)),
    canMoveTask: (task) =>
      canEditAllTasks || (isTeamMember && Boolean(userId) && task.assigneeIds.includes(userId!)),
  };
}
