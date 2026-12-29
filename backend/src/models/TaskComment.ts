import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ITaskComment extends Document {
  taskId: mongoose.Types.ObjectId;
  authorId: mongoose.Types.ObjectId;
  body: string;
  mentionUserIds: mongoose.Types.ObjectId[];
  attachments: {
    name: string;
    url: string;
    storageKey?: string;
    mimeType: string;
    sizeBytes: number;
  }[];
  createdAt: Date;
  updatedAt: Date;
}

const taskCommentSchema = new Schema<ITaskComment>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    mentionUserIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    attachments: {
      type: [
        {
          name: String,
          url: String,
          storageKey: String,
          mimeType: String,
          sizeBytes: Number,
        },
      ],
      default: [],
    },
  },
  { collection: 'task_comments', timestamps: true }
);

taskCommentSchema.index({ taskId: 1, createdAt: 1 });

export const TaskComment: Model<ITaskComment> = (mongoose.models.TaskComment as Model<ITaskComment>) || mongoose.model<ITaskComment>('TaskComment', taskCommentSchema);
