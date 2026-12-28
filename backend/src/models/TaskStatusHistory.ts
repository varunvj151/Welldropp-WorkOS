import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ITaskStatusHistory extends Document {
  taskId: mongoose.Types.ObjectId;
  fromStatus?: string | null;
  toStatus: string;
  changedBy: mongoose.Types.ObjectId;
  note?: string;
  createdAt: Date;
}

const taskStatusHistorySchema = new Schema<ITaskStatusHistory>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, required: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String, default: '', maxlength: 1000 },
  },
  { collection: 'task_status_history', timestamps: { createdAt: true, updatedAt: false } }
);

taskStatusHistorySchema.index({ taskId: 1, createdAt: -1 });

export const TaskStatusHistory: Model<ITaskStatusHistory> = (mongoose.models.TaskStatusHistory as Model<ITaskStatusHistory>) || mongoose.model<ITaskStatusHistory>('TaskStatusHistory', taskStatusHistorySchema);
