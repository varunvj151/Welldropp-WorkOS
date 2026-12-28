import mongoose, { Document, Model, Schema } from 'mongoose';
import { QualityRating } from '../utils/scoring';

export interface ITaskSubmission extends Document {
  taskId: mongoose.Types.ObjectId;
  submittedBy: mongoose.Types.ObjectId;
  summary: string;
  evidenceLinks: string[];
  attachments: {
    name: string;
    url: string;
    storageKey?: string;
    storageProvider?: 's3' | 'local';
    mimeType: string;
    sizeBytes: number;
  }[];
  idempotencyKey?: string | null;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REVISION_REQUIRED' | 'REJECTED';
  reviewedBy?: mongoose.Types.ObjectId | null;
  reviewedAt?: Date | null;
  qualityRating?: QualityRating | null;
  qualityFactor?: number | null;
  awardedPoints?: number | null;
  reviewNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const taskSubmissionSchema = new Schema<ITaskSubmission>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    summary: { type: String, required: true, trim: true, maxlength: 4000 },
    evidenceLinks: { type: [String], default: [] },
    attachments: {
      type: [
        {
          name: String,
          url: String,
          storageKey: String,
          storageProvider: { type: String, enum: ['s3', 'local'], default: 'local' },
          mimeType: String,
          sizeBytes: Number,
        },
      ],
      default: [],
    },
    idempotencyKey: { type: String, default: null },
    status: {
      type: String,
      enum: ['PENDING_REVIEW', 'APPROVED', 'REVISION_REQUIRED', 'REJECTED'],
      default: 'PENDING_REVIEW',
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    qualityRating: {
      type: String,
      enum: ['EXCELLENT', 'MEETS_EXPECTATIONS', 'MINOR_CORRECTIONS', 'NOT_ACCEPTED', null],
      default: null,
    },
    qualityFactor: { type: Number, default: null },
    awardedPoints: { type: Number, default: null },
    reviewNotes: { type: String, default: '', maxlength: 3000 },
  },
  { collection: 'task_submissions', timestamps: true }
);

taskSubmissionSchema.index({ taskId: 1, createdAt: -1 });
taskSubmissionSchema.index(
  { submittedBy: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const TaskSubmission: Model<ITaskSubmission> = (mongoose.models.TaskSubmission as Model<ITaskSubmission>) || mongoose.model<ITaskSubmission>('TaskSubmission', taskSubmissionSchema);
