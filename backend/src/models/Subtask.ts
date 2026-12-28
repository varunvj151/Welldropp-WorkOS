import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ISubtask extends Document {
  taskId: mongoose.Types.ObjectId;
  title: string;
  assigneeId?: mongoose.Types.ObjectId | null;
  status: 'TODO' | 'IN_PROGRESS' | 'DONE';
  order: number;
  completedAt?: Date | null;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const subtaskSchema = new Schema<ISubtask>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    assigneeId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['TODO', 'IN_PROGRESS', 'DONE'], default: 'TODO' },
    order: { type: Number, default: 0 },
    completedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'subtasks', timestamps: true }
);

subtaskSchema.index({ taskId: 1, order: 1 });

export const Subtask: Model<ISubtask> = (mongoose.models.Subtask as Model<ISubtask>) || mongoose.model<ISubtask>('Subtask', subtaskSchema);
