import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ITrainingRun extends Document {
  runId: string;
  projectId: mongoose.Types.ObjectId;
  modelId: mongoose.Types.ObjectId;
  datasetId?: mongoose.Types.ObjectId | null;
  datasetVersion?: string;
  externalRunRef?: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  hyperparameters: Record<string, string | number | boolean>;
  metrics: Record<string, number>;
  epochs?: number;
  durationMinutes?: number;
  computeTarget?: string;
  artifactUri?: string;
  notes?: string;
  startedAt?: Date | null;
  finishedAt?: Date | null;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const trainingRunSchema = new Schema<ITrainingRun>(
  {
    runId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    modelId: { type: Schema.Types.ObjectId, ref: 'ModelRegistry', required: true, index: true },
    datasetId: { type: Schema.Types.ObjectId, ref: 'Dataset', default: null },
    datasetVersion: { type: String, default: '' },
    externalRunRef: { type: String, default: '' },
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'],
      default: 'QUEUED',
      index: true,
    },
    hyperparameters: { type: Schema.Types.Mixed, default: {} },
    metrics: { type: Schema.Types.Mixed, default: {} },
    epochs: { type: Number, default: 0 },
    durationMinutes: { type: Number, default: 0 },
    computeTarget: { type: String, default: 'External GPU Cluster' },
    artifactUri: { type: String, default: '' },
    notes: { type: String, default: '', maxlength: 3000 },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'training_runs', timestamps: true }
);

trainingRunSchema.index({ modelId: 1, createdAt: -1 });

export const TrainingRun: Model<ITrainingRun> = (mongoose.models.TrainingRun as Model<ITrainingRun>) || mongoose.model<ITrainingRun>('TrainingRun', trainingRunSchema);
