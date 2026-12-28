import mongoose, { Document, Model, Schema } from 'mongoose';

export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_REASSIGNED'
  | 'TASK_SUBMITTED'
  | 'TASK_APPROVED'
  | 'TASK_REJECTED'
  | 'TASK_REVISION_REQUIRED'
  | 'TASK_BLOCKER'
  | 'EXTENSION_REQUESTED'
  | 'EXTENSION_DECISION'
  | 'DEADLINE_APPROACHING'
  | 'TASK_OVERDUE'
  | 'POINTS_AWARDED'
  | 'PROJECT_UPDATE'
  | 'MILESTONE_ALERT'
  | 'ANNOUNCEMENT'
  | 'MENTION'
  | 'WORKFORCE_ACTIVITY';

export interface INotification extends Document {
  userId: mongoose.Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  priority: 'DEFAULT' | 'HIGH';
  channelId: string;
  data: Record<string, string>;
  read: boolean;
  readAt?: Date | null;
  dedupeKey?: string | null;
  pushSent: boolean;
  pushSentAt?: Date | null;
  pushError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: [
        'TASK_ASSIGNED',
        'TASK_REASSIGNED',
        'TASK_SUBMITTED',
        'TASK_APPROVED',
        'TASK_REJECTED',
        'TASK_REVISION_REQUIRED',
        'TASK_BLOCKER',
        'EXTENSION_REQUESTED',
        'EXTENSION_DECISION',
        'DEADLINE_APPROACHING',
        'TASK_OVERDUE',
        'POINTS_AWARDED',
        'PROJECT_UPDATE',
        'MILESTONE_ALERT',
        'ANNOUNCEMENT',
        'MENTION',
        'WORKFORCE_ACTIVITY',
      ],
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    priority: { type: String, enum: ['DEFAULT', 'HIGH'], default: 'DEFAULT' },
    channelId: { type: String, default: 'workos_default' },
    data: { type: Schema.Types.Mixed, default: {} },
    read: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
    // Prevents duplicate notification delivery
    dedupeKey: { type: String, default: null },
    pushSent: { type: Boolean, default: false },
    pushSentAt: { type: Date, default: null },
    pushError: { type: String, default: null },
  },
  { collection: 'notifications', timestamps: true }
);

notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }
);

export const Notification: Model<INotification> = (mongoose.models.Notification as Model<INotification>) || mongoose.model<INotification>('Notification', notificationSchema);
