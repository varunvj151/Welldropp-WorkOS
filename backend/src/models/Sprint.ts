import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ISprint extends Document {
  projectId: mongoose.Types.ObjectId;
  name: string;
  goal?: string;
  startDate: Date;
  endDate: Date;
  status: 'PLANNED' | 'ACTIVE' | 'COMPLETED';
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const sprintSchema = new Schema<ISprint>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    goal: { type: String, default: '', maxlength: 1000 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['PLANNED', 'ACTIVE', 'COMPLETED'], default: 'PLANNED', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'sprints', timestamps: true }
);

sprintSchema.index({ projectId: 1, status: 1 });

export const Sprint: Model<ISprint> = (mongoose.models.Sprint as Model<ISprint>) || mongoose.model<ISprint>('Sprint', sprintSchema);
