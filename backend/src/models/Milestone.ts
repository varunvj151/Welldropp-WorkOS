import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IMilestone extends Document {
  projectId: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  dueDate?: Date | null;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'DELAYED';
  progress: number;
  completedAt?: Date | null;
  order: number;
  alertSent?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const milestoneSchema = new Schema<IMilestone>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 1000 },
    dueDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'DELAYED'],
      default: 'PENDING',
      index: true,
    },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    completedAt: { type: Date, default: null },
    order: { type: Number, default: 0 },
    alertSent: { type: Boolean, default: false },
  },
  { collection: 'milestones', timestamps: true }
);

milestoneSchema.index({ projectId: 1, order: 1 });

export const Milestone: Model<IMilestone> = (mongoose.models.Milestone as Model<IMilestone>) || mongoose.model<IMilestone>('Milestone', milestoneSchema);
