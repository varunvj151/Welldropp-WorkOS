import mongoose, { Document, Model, Schema } from 'mongoose';
import { ComplexityLevel, QualityRating } from '../utils/scoring';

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

export type TaskCategory =
  | 'SOFTWARE_DEV'
  | 'RESEARCH'
  | 'COMPUTER_VISION'
  | 'AI_ML'
  | 'QA_TESTING'
  | 'DEVOPS'
  | 'DESIGN'
  | 'DOCUMENTATION'
  | 'MAINTENANCE'
  | (string & {});

export interface IChecklistItem {
  _id?: mongoose.Types.ObjectId;
  text: string;
  completed: boolean;
  completedBy?: mongoose.Types.ObjectId | null;
  completedAt?: Date | null;
}

export interface IAttachment {
  _id?: mongoose.Types.ObjectId;
  name: string;
  url: string;
  storageKey?: string;
  storageProvider?: 's3' | 'local';
  mimeType: string;
  sizeBytes: number;
  uploadedBy: mongoose.Types.ObjectId;
  uploadedAt: Date;
}

export interface IBlockerReport {
  reason: string;
  reportedBy: mongoose.Types.ObjectId;
  reportedAt: Date;
  resolved: boolean;
  resolvedAt?: Date | null;
  resolutionNote?: string;
}

export interface IDeadlineExtensionRequest {
  _id?: mongoose.Types.ObjectId;
  requestedBy: mongoose.Types.ObjectId;
  requestedDeadline: Date;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: mongoose.Types.ObjectId | null;
  reviewedAt?: Date | null;
  reviewNote?: string;
  createdAt: Date;
}

export interface IRecurrenceRule {
  enabled: boolean;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  interval: number;
  nextRunAt?: Date | null;
  endDate?: Date | null;
}

export interface ITask extends Document {
  taskId: string;
  title: string;
  description: string;
  projectId: mongoose.Types.ObjectId;
  sprintId?: mongoose.Types.ObjectId | null;
  milestoneId?: mongoose.Types.ObjectId | null;
  category: TaskCategory;
  priority: TaskPriority;
  status: TaskStatus;
  assigneeIds: mongoose.Types.ObjectId[];
  primaryAssigneeId?: mongoose.Types.ObjectId | null;
  reviewerId?: mongoose.Types.ObjectId | null;
  startDate?: Date | null;
  deadline?: Date | null;
  complexity: ComplexityLevel;
  estimatedHours: number;
  basePoints: number;
  qualityRating?: QualityRating | null;
  qualityFactor?: number | null;
  earnedPoints?: number | null;
  progress: number;
  checklist: IChecklistItem[];
  dependencyIds: mongoose.Types.ObjectId[];
  attachments: IAttachment[];
  blocker?: IBlockerReport | null;
  extensionRequests: IDeadlineExtensionRequest[];
  recurrence?: IRecurrenceRule;
  parentTemplateTaskId?: mongoose.Types.ObjectId | null;
  isApprovedLeaveProtected?: boolean;
  acceptedAt?: Date | null;
  startedAt?: Date | null;
  submittedAt?: Date | null;
  completedAt?: Date | null;
  deadlineReminderSent?: boolean;
  overdueAlertSent?: boolean;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const checklistSchema = new Schema<IChecklistItem>(
  {
    text: { type: String, required: true, trim: true, maxlength: 300 },
    completed: { type: Boolean, default: false },
    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
  },
  { _id: true }
);

const attachmentSchema = new Schema<IAttachment>(
  {
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true },
    storageKey: { type: String, default: '' },
    storageProvider: { type: String, enum: ['s3', 'local'], default: 'local' },
    mimeType: { type: String, default: 'application/octet-stream' },
    sizeBytes: { type: Number, default: 0 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const blockerSchema = new Schema<IBlockerReport>(
  {
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reportedAt: { type: Date, default: Date.now },
    resolved: { type: Boolean, default: false },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, default: '' },
  },
  { _id: false }
);

const extensionRequestSchema = new Schema<IDeadlineExtensionRequest>(
  {
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requestedDeadline: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const recurrenceSchema = new Schema<IRecurrenceRule>(
  {
    enabled: { type: Boolean, default: false },
    frequency: { type: String, enum: ['DAILY', 'WEEKLY', 'MONTHLY'], default: 'WEEKLY' },
    interval: { type: Number, min: 1, max: 30, default: 1 },
    nextRunAt: { type: Date, default: null },
    endDate: { type: Date, default: null },
  },
  { _id: false }
);

const taskSchema = new Schema<ITask>(
  {
    taskId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 8000 },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sprintId: { type: Schema.Types.ObjectId, ref: 'Sprint', default: null, index: true },
    milestoneId: { type: Schema.Types.ObjectId, ref: 'Milestone', default: null },
    category: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 40,
      default: 'SOFTWARE_DEV',
      index: true,
    },
    priority: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      default: 'MEDIUM',
      index: true,
    },
    status: {
      type: String,
      enum: [
        'BACKLOG',
        'ASSIGNED',
        'ACCEPTED',
        'IN_PROGRESS',
        'BLOCKED',
        'ON_HOLD',
        'SUBMITTED_FOR_REVIEW',
        'REVISION_REQUIRED',
        'COMPLETED',
        'CANCELLED',
      ],
      default: 'BACKLOG',
      index: true,
    },
    assigneeIds: [{ type: Schema.Types.ObjectId, ref: 'User', index: true }],
    primaryAssigneeId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    reviewerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    startDate: { type: Date, default: null },
    deadline: { type: Date, default: null, index: true },
    complexity: {
      type: String,
      enum: ['VERY_LOW', 'LOW', 'MEDIUM', 'HIGH', 'VERY_HIGH'],
      default: 'MEDIUM',
    },
    estimatedHours: { type: Number, min: 0, max: 1000, default: 4 },
    basePoints: { type: Number, min: 0, max: 10000, default: 25 },
    qualityRating: {
      type: String,
      enum: ['EXCELLENT', 'MEETS_EXPECTATIONS', 'MINOR_CORRECTIONS', 'NOT_ACCEPTED', null],
      default: null,
    },
    qualityFactor: { type: Number, default: null },
    earnedPoints: { type: Number, default: null },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    checklist: { type: [checklistSchema], default: [] },
    dependencyIds: [{ type: Schema.Types.ObjectId, ref: 'Task' }],
    attachments: { type: [attachmentSchema], default: [] },
    blocker: { type: blockerSchema, default: null },
    extensionRequests: { type: [extensionRequestSchema], default: [] },
    recurrence: { type: recurrenceSchema, default: () => ({ enabled: false }) },
    parentTemplateTaskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
    isApprovedLeaveProtected: { type: Boolean, default: false },
    acceptedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    deadlineReminderSent: { type: Boolean, default: false },
    overdueAlertSent: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'tasks', timestamps: true, optimisticConcurrency: true }
);

taskSchema.index({ projectId: 1, status: 1 });
taskSchema.index({ assigneeIds: 1, status: 1 });
taskSchema.index({ status: 1, deadline: 1 });
taskSchema.index({ sprintId: 1, status: 1 });
taskSchema.index({ 'recurrence.enabled': 1, 'recurrence.nextRunAt': 1 });
taskSchema.index({ title: 'text', description: 'text', taskId: 'text' });

export const Task: Model<ITask> = (mongoose.models.Task as Model<ITask>) || mongoose.model<ITask>('Task', taskSchema);
