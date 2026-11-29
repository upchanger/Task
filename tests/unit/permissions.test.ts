import { describe, expect, it } from 'vitest';
import { normalizeProjectRole, resolvePermissions } from '@/utils/permissions';

describe('RBAC permission resolver', () => {
  const assignedTask = { assigneeIds: ['u1'] };
  const unassignedTask = { assigneeIds: ['u2'] };

  it('normalizes legacy editor role to team_member', () => {
    expect(normalizeProjectRole('editor')).toBe('team_member');
    expect(normalizeProjectRole('team_member')).toBe('team_member');
    expect(normalizeProjectRole('lead')).toBe('lead');
    expect(normalizeProjectRole('viewer')).toBe('viewer');
  });

  it('grants full workspace and project access to Owner', () => {
    const p = resolvePermissions({ userId: 'u1', workspaceRole: 'owner', projectVisibility: 'private' });
    expect(p.canEditWorkspaceSettings).toBe(true);
    expect(p.canDeleteWorkspace).toBe(true);
    expect(p.canInviteWorkspaceAdmin).toBe(true);
    expect(p.canChangeWorkspaceRoles).toBe(true);
    expect(p.canCreateProject).toBe(true);
    expect(p.canCreateTask).toBe(true);
    expect(p.canEditTask(unassignedTask)).toBe(true);
    expect(p.canMoveTask(unassignedTask)).toBe(true);
    expect(p.canRemoveWorkspaceMember('owner', 1, 'u1')).toBe(false);
    expect(p.canRemoveWorkspaceMember('owner', 2, 'u1')).toBe(true);
  });

  it('gives Admin full project access but restricts workspace management', () => {
    const p = resolvePermissions({ userId: 'u1', workspaceRole: 'admin', projectVisibility: 'private' });
    expect(p.canEditWorkspaceSettings).toBe(false);
    expect(p.canDeleteWorkspace).toBe(false);
    expect(p.canInviteWorkspaceMembers).toBe(true);
    expect(p.canInviteWorkspaceAdmin).toBe(false);
    expect(p.canChangeWorkspaceRoles).toBe(false);
    expect(p.canRemoveWorkspaceMember('member', 1, 'u2')).toBe(true);
    expect(p.canRemoveWorkspaceMember('admin', 1, 'u2')).toBe(false);
    expect(p.canCreateProject).toBe(true);
    expect(p.canEditProjectSettings).toBe(true);
    expect(p.canCreateTask).toBe(true);
    expect(p.canAssignProjectRole('lead')).toBe(true);
  });

  it('gives Project Lead task & member management except Lead role and project settings', () => {
    const p = resolvePermissions({
      userId: 'u1',
      workspaceRole: 'member',
      projectRole: 'lead',
      projectVisibility: 'private',
    });
    expect(p.canCreateTask).toBe(true);
    expect(p.canDeleteTask).toBe(true);
    expect(p.canAssignTask).toBe(true);
    expect(p.canEditTask(unassignedTask)).toBe(true);
    expect(p.canEditProjectSettings).toBe(false);
    expect(p.canDeleteProject).toBe(false);
    expect(p.canAssignProjectRole('team_member')).toBe(true);
    expect(p.canAssignProjectRole('viewer')).toBe(true);
    expect(p.canAssignProjectRole('lead')).toBe(false);
    expect(p.canRemoveProjectMember('lead', 1)).toBe(false);
    expect(p.canRemoveProjectMember('team_member', 1)).toBe(true);
  });

  it('restricts Team Member to editing and moving only their own assigned tasks', () => {
    const p = resolvePermissions({
      userId: 'u1',
      workspaceRole: 'member',
      projectRole: 'team_member',
      projectVisibility: 'workspace',
    });
    expect(p.canCreateTask).toBe(false);
    expect(p.canDeleteTask).toBe(false);
    expect(p.canAssignTask).toBe(false);
    expect(p.canEditTask(assignedTask)).toBe(true);
    expect(p.canEditTask(unassignedTask)).toBe(false);
    expect(p.canMoveTask(assignedTask)).toBe(true);
    expect(p.canMoveTask(unassignedTask)).toBe(false);
  });

  it('treats unassigned Members on public projects as Viewers and blocks private projects', () => {
    const pub = resolvePermissions({
      userId: 'u1',
      workspaceRole: 'member',
      projectRole: null,
      projectVisibility: 'workspace',
    });
    expect(pub.effectiveProjectRole).toBe('viewer');
    expect(pub.canViewProject).toBe(true);
    expect(pub.canEditTask(assignedTask)).toBe(false);
    expect(pub.canComment).toBe(false);

    const priv = resolvePermissions({
      userId: 'u1',
      workspaceRole: 'member',
      projectRole: null,
      projectVisibility: 'private',
    });
    expect(priv.effectiveProjectRole).toBe('none');
    expect(priv.canViewProject).toBe(false);
  });
});
