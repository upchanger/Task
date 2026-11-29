import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/services/firebase/app';
import type {
  Project,
  ProjectMember,
  ProjectRole,
  ProjectStatus,
  ProjectStatusConfig,
  ProjectVisibility,
  TaskItem,
  WorkspaceMember,
  WorkspaceRole,
} from '@/types/domain';

export const DEFAULT_PROJECT_STATUSES: ProjectStatusConfig[] = [
  { id: 'todo', label: 'To Do', color: '#93877D', order: 0, category: 'todo' },
  { id: 'in_progress', label: 'In Progress', color: '#D9822B', order: 1, category: 'in_progress' },
  { id: 'in_review', label: 'In Review', color: '#C85A32', order: 2, category: 'review' },
  { id: 'completed', label: 'Completed', color: '#2E7D5B', order: 3, category: 'done' },
];

export function subscribeWorkspaceProjects(
  workspaceId: string,
  userId: string,
  role: WorkspaceRole | null,
  onData: (projects: Project[]) => void,
): Unsubscribe {
  const projectsCol = collection(db, 'workspaces', workspaceId, 'projects');

  if (role === 'owner' || role === 'admin') {
    const q = query(projectsCol, orderBy('createdAt', 'desc'));
    return onSnapshot(
      q,
      (snap) => onData(snap.docs.map((d) => d.data() as Project)),
      (err) => console.error('Failed to load workspace projects:', err),
    );
  }

  // For 'member' role, query workspace-visible and member-specific private projects separately
  // so Firestore list security rules can validate each query statically.
  let publicProjects: Project[] = [];
  let privateProjects: Project[] = [];

  const emitMerged = () => {
    const byId = new Map<string, Project>();
    [...publicProjects, ...privateProjects].forEach((p) => byId.set(p.id, p));
    const merged = Array.from(byId.values()).sort(
      (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0),
    );
    onData(merged);
  };

  const unsubPublic = onSnapshot(
    query(projectsCol, where('visibility', '==', 'workspace')),
    (snap) => {
      publicProjects = snap.docs.map((d) => d.data() as Project);
      emitMerged();
    },
    (err) => console.error('Failed to load workspace projects:', err),
  );

  const unsubPrivate = onSnapshot(
    query(projectsCol, where('memberIds', 'array-contains', userId)),
    (snap) => {
      privateProjects = snap.docs.map((d) => d.data() as Project);
      emitMerged();
    },
    (err) => console.error('Failed to load private projects:', err),
  );

  return () => {
    unsubPublic();
    unsubPrivate();
  };
}

export function subscribeProject(
  workspaceId: string,
  projectId: string,
  onData: (project: Project | null) => void,
): Unsubscribe {
  return onSnapshot(doc(db, 'workspaces', workspaceId, 'projects', projectId), (snap) => {
    onData(snap.exists() ? (snap.data() as Project) : null);
  });
}

export async function createProject(
  workspaceId: string,
  userId: string,
  input: {
    name: string;
    description?: string;
    status: ProjectStatus;
    visibility: ProjectVisibility;
    color: string;
    startDate?: string;
    deadline?: string;
  },
): Promise<string> {
  const ref = doc(collection(db, 'workspaces', workspaceId, 'projects'));
  await setDoc(ref, {
    id: ref.id,
    workspaceId,
    name: input.name.trim(),
    description: input.description?.trim() ?? '',
    status: input.status,
    visibility: input.visibility,
    color: input.color,
    startDate: input.startDate ? Timestamp.fromDate(new Date(input.startDate)) : null,
    deadline: input.deadline ? Timestamp.fromDate(new Date(input.deadline)) : null,
    createdBy: userId,
    memberIds: [userId],
    statuses: DEFAULT_PROJECT_STATUSES,
    taskCount: 0,
    completedTaskCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateProject(
  workspaceId: string,
  projectId: string,
  input: Partial<{
    name: string;
    description: string;
    status: ProjectStatus;
    visibility: ProjectVisibility;
    color: string;
    startDate: string | null;
    deadline: string | null;
  }>,
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (input.name !== undefined) payload.name = input.name.trim();
  if (input.description !== undefined) payload.description = input.description.trim();
  if (input.status !== undefined) payload.status = input.status;
  if (input.visibility !== undefined) payload.visibility = input.visibility;
  if (input.color !== undefined) payload.color = input.color;
  if (input.startDate !== undefined) {
    payload.startDate = input.startDate ? Timestamp.fromDate(new Date(input.startDate)) : null;
  }
  if (input.deadline !== undefined) {
    payload.deadline = input.deadline ? Timestamp.fromDate(new Date(input.deadline)) : null;
  }

  await updateDoc(doc(db, 'workspaces', workspaceId, 'projects', projectId), payload);
}

export function subscribeProjectMembers(
  workspaceId: string,
  projectId: string,
  onData: (members: ProjectMember[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'workspaces', workspaceId, 'projects', projectId, 'members'),
    orderBy('addedAt', 'asc'),
  );
  return onSnapshot(q, (snap) => {
    onData(snap.docs.map((d) => d.data() as ProjectMember));
  });
}

export async function addProjectMember(
  workspaceId: string,
  projectId: string,
  member: WorkspaceMember,
  role: ProjectRole = 'team_member',
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'workspaces', workspaceId, 'projects', projectId, 'members', member.userId),
    {
      userId: member.userId,
      role,
      displayName: member.displayName,
      photoURL: member.photoURL,
      addedAt: serverTimestamp(),
    },
  );
  batch.update(doc(db, 'workspaces', workspaceId, 'projects', projectId), {
    memberIds: arrayUnion(member.userId),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function updateProjectMemberRole(
  workspaceId: string,
  projectId: string,
  userId: string,
  role: ProjectRole,
): Promise<void> {
  if (role !== 'lead') {
    const leadsSnap = await getDocs(
      query(
        collection(db, 'workspaces', workspaceId, 'projects', projectId, 'members'),
        where('role', '==', 'lead'),
      ),
    );
    if (leadsSnap.size <= 1 && leadsSnap.docs[0]?.id === userId) {
      throw new Error('Every project must have at least one Lead. Assign another Lead first.');
    }
  }
  await updateDoc(
    doc(db, 'workspaces', workspaceId, 'projects', projectId, 'members', userId),
    { role },
  );
}

export async function removeProjectMember(
  workspaceId: string,
  projectId: string,
  userId: string,
): Promise<void> {
  const membersCol = collection(db, 'workspaces', workspaceId, 'projects', projectId, 'members');
  const memberSnap = await getDoc(doc(membersCol, userId));
  const memberData = memberSnap.exists() ? (memberSnap.data() as ProjectMember) : null;

  const leadsSnap = await getDocs(query(membersCol, where('role', '==', 'lead')));
  if (memberData?.role === 'lead' && leadsSnap.size <= 1) {
    throw new Error('Every project must have at least one Lead. Assign another Lead first.');
  }

  // 1. Revoke project membership
  const batch = writeBatch(db);
  batch.delete(doc(membersCol, userId));
  batch.update(doc(db, 'workspaces', workspaceId, 'projects', projectId), {
    memberIds: arrayRemove(userId),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  // 2. Unassign all tasks assigned to this member while preserving task records, comments & activity
  const tasksSnap = await getDocs(
    query(
      collection(db, 'workspaces', workspaceId, 'projects', projectId, 'tasks'),
      where('assigneeIds', 'array-contains', userId),
    ),
  );
  if (!tasksSnap.empty) {
    const taskBatch = writeBatch(db);
    tasksSnap.docs.forEach((d) => {
      const task = d.data() as TaskItem;
      taskBatch.update(d.ref, {
        assigneeIds: task.assigneeIds.filter((id) => id !== userId),
        assigneeSummaries: task.assigneeSummaries.filter((a) => a.uid !== userId),
        updatedAt: serverTimestamp(),
      });
    });
    await taskBatch.commit();

    // 3. Notify project Leads about unassigned tasks
    const actor = auth.currentUser;
    if (actor) {
      const removedName = memberData?.displayName || 'A member';
      const projectSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'projects', projectId));
      const projectName = projectSnap.exists() ? (projectSnap.data().name as string) : 'Project';
      for (const leadDoc of leadsSnap.docs) {
        if (leadDoc.id === userId || leadDoc.id === actor.uid) continue;
        await addDoc(collection(db, 'users', leadDoc.id, 'notifications'), {
          type: 'project_update',
          title: `Tasks unassigned in ${projectName}`,
          body: `${removedName} was removed from ${projectName}. ${tasksSnap.size} task(s) are now unassigned.`,
          workspaceId,
          projectId,
          taskId: null,
          actorId: actor.uid,
          actorName: actor.displayName || actor.email || 'Admin',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  }
}

export async function deleteProjectById(workspaceId: string, projectId: string): Promise<void> {
  const tasksSnap = await getDocs(
    collection(db, 'workspaces', workspaceId, 'projects', projectId, 'tasks'),
  );
  for (const taskDoc of tasksSnap.docs) {
    const commentsSnap = await getDocs(
      collection(
        db,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'tasks',
        taskDoc.id,
        'comments',
      ),
    );
    if (!commentsSnap.empty) {
      const b = writeBatch(db);
      commentsSnap.docs.forEach((c) => b.delete(c.ref));
      await b.commit();
    }
    await deleteDoc(taskDoc.ref);
  }

  const projMembersSnap = await getDocs(
    collection(db, 'workspaces', workspaceId, 'projects', projectId, 'members'),
  );
  if (!projMembersSnap.empty) {
    const b = writeBatch(db);
    projMembersSnap.docs.forEach((m) => b.delete(m.ref));
    await b.commit();
  }

  await deleteDoc(doc(db, 'workspaces', workspaceId, 'projects', projectId));
}
