export type Role = 'ADMIN' | 'WORKER';

export interface NotificationPrefs {
  pushEnabled: boolean;
  tasks: boolean;
  deadlines: boolean;
  approvals: boolean;
  announcements: boolean;
  soundEnabled: boolean;
}

export interface DepartmentRef {
  _id?: string;
  id?: string;
  code: string;
  name: string;
  description?: string;
  employeeCount?: number;
  teamCount?: number;
}

export interface TeamRef {
  _id?: string;
  id?: string;
  code: string;
  name: string;
  focusArea?: string;
  departmentId?: DepartmentRef | string | null;
  memberCount?: number;
  members?: { user: UserProfile; isPrimary: boolean; roleInTeam: string }[];
}

export interface UserProfile {
  _id?: string;
  id: string;
  empId: string;
  email?: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string;
  role: Role;
  status?: 'ACTIVE' | 'DEACTIVATED';
  department?: DepartmentRef | null;
  departmentId?: DepartmentRef | string | null;
  position?: { _id?: string; code: string; title: string; level?: string } | null;
  designation?: string;
  skills?: string[];
  mustChangePassword?: boolean;
  totalPoints?: number;
  notificationPrefs?: NotificationPrefs;
  themePreference?: 'light' | 'dark' | 'system';
  teams?: { team: TeamRef; isPrimary: boolean; roleInTeam: string }[];
  joinedAt?: string;
  lastLoginAt?: string;
}

export type ProjectCategory =
  | 'CLIENT_SOFTWARE'
  | 'INTERNAL_SOFTWARE'
  | 'RESEARCH_AND_DEVELOPMENT'
  | 'COMPUTER_VISION'
  | 'AI_ML'
  | 'MAINTENANCE'
  | (string & {});

export type ProjectStatus =
  | 'PROPOSAL'
  | 'PLANNING'
  | 'ACTIVE'
  | 'ON_HOLD'
  | 'REVIEW'
  | 'COMPLETED'
  | 'ARCHIVED';

export interface ProjectItem {
  id: string;
  _id?: string;
  projectId: string;
  name: string;
  description: string;
  category: ProjectCategory;
  status: ProjectStatus;
  ownerId?: UserProfile | string;
  contributorIds?: (UserProfile | string)[];
  assignedTeamIds?: (TeamRef | string)[];
  startDate?: string;
  endDate?: string;
  progress: number;
  totalTasks?: number;
  completedTasks?: number;
  totalMilestones?: number;
  completedMilestones?: number;
  clientName?: string;
  tags?: string[];
  documents?: { title: string; url: string; mimeType?: string; uploadedAt: string }[];
}

export interface MilestoneItem {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  dueDate?: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'DELAYED';
  progress: number;
}

export type TaskStatus =
  | 'BACKLOG'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'BLOCKED'
  | 'ON_HOLD'
  | 'SUBMITTED_FOR_REVIEW'
  | 'REVISION_REQUIRED'
  | 'COMPLETED'
  | 'CANCELLED';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type ComplexityLevel = 'VERY_LOW' | 'LOW' | 'MEDIUM' | 'HIGH' | 'VERY_HIGH';
export type QualityRating = 'EXCELLENT' | 'MEETS_EXPECTATIONS' | 'MINOR_CORRECTIONS' | 'NOT_ACCEPTED';

export interface TaskItem {
  id: string;
  _id?: string;
  taskId: string;
  title: string;
  description: string;
  projectId: ProjectItem | string;
  sprintId?: { _id?: string; name: string; status: string } | string | null;
  category: string;
  priority: TaskPriority;
  status: TaskStatus;
  assigneeIds?: (UserProfile | string)[];
  primaryAssigneeId?: UserProfile | null;
  reviewerId?: UserProfile | null;
  startDate?: string;
  deadline?: string;
  complexity: ComplexityLevel;
  estimatedHours: number;
  basePoints: number;
  qualityRating?: QualityRating | null;
  qualityFactor?: number | null;
  earnedPoints?: number | null;
  progress: number;
  checklist: { _id?: string; text: string; completed: boolean }[];
  blocker?: { reason: string; reportedAt: string; resolved: boolean; resolutionNote?: string } | null;
  extensionRequests?: {
    _id: string;
    requestedDeadline: string;
    reason: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    reviewNote?: string;
    createdAt: string;
  }[];
  attachments?: { name: string; url: string; mimeType: string; sizeBytes: number }[];
  updatedAt?: string;
}

export interface NotificationItem {
  _id?: string;
  id?: string;
  type: string;
  title: string;
  body: string;
  priority: 'DEFAULT' | 'HIGH';
  channelId: string;
  data: Record<string, string>;
  read: boolean;
  pushSent?: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  empId: string;
  fullName: string;
  designation: string;
  department?: DepartmentRef | null;
  periodPoints: number;
  tasksScored: number;
  avgQuality: number;
  timelinessRate: number;
  consistencyDays: number;
  metricValue: number;
  isSelf: boolean;
}

export interface ScoreLedgerItem {
  id: string;
  userId?: UserProfile | string;
  taskId?: { taskId: string; title: string } | string | null;
  entryType: string;
  category: string;
  basePoints: number;
  qualityRating?: QualityRating | null;
  qualityFactor: number;
  earnedPoints: number;
  timely: boolean;
  reason: string;
  awardedBy?: { empId: string; fullName: string } | string;
  awardedAt: string;
}

export interface ResearchExperimentItem {
  id: string;
  experimentId: string;
  projectId: { _id?: string; projectId: string; name: string } | string;
  title: string;
  objective: string;
  hypothesis: string;
  methodology: string;
  results: string;
  findings: string;
  documentationUrl?: string;
  status: 'DRAFT' | 'ACTIVE' | 'REVIEW' | 'CONCLUDED' | 'ARCHIVED';
  metrics: Record<string, number | string>;
  tags: string[];
  updatedAt: string;
}

export interface DatasetItem {
  id: string;
  datasetId: string;
  projectId: { _id?: string; projectId: string; name: string } | string;
  name: string;
  description: string;
  modality: string;
  taskType: string;
  classes: string[];
  versions: { version: string; sampleCount: number; storageUri: string; splitSummary?: string; releasedAt: string }[];
  annotations: { batchName: string; totalItems: number; annotatedItems: number; status: string; tool?: string }[];
}

export interface ModelItem {
  id: string;
  modelId: string;
  projectId: { _id?: string; projectId: string; name: string } | string;
  name: string;
  architecture: string;
  framework: string;
  taskType: string;
  currentVersion: string;
  stage: 'EXPERIMENT' | 'STAGING' | 'PRODUCTION' | 'ARCHIVED';
  latestMetrics: Record<string, number>;
  deployments: { environment: string; endpointOrTarget: string; version: string; status: string; deployedAt: string }[];
}

export interface TrainingRunItem {
  id: string;
  runId: string;
  modelId: { modelId: string; name: string; architecture: string } | string;
  datasetVersion?: string;
  externalRunRef?: string;
  status: string;
  hyperparameters: Record<string, string | number | boolean>;
  metrics: Record<string, number>;
  epochs?: number;
  durationMinutes?: number;
  computeTarget?: string;
  createdAt: string;
}
