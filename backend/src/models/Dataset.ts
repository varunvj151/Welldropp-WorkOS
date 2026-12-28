import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IDatasetVersion {
  version: string;
  sampleCount: number;
  storageUri: string;
  checksum?: string;
  splitSummary?: string;
  notes?: string;
  releasedBy: mongoose.Types.ObjectId;
  releasedAt: Date;
}

export interface IAnnotationRecord {
  batchName: string;
  totalItems: number;
  annotatedItems: number;
  assigneeId?: mongoose.Types.ObjectId | null;
  status: 'QUEUED' | 'IN_PROGRESS' | 'REVIEW' | 'COMPLETED';
  tool?: string;
  updatedAt: Date;
}

export interface IDataset extends Document {
  datasetId: string;
  projectId: mongoose.Types.ObjectId;
  name: string;
  description: string;
  modality: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'TEXT' | 'MULTIMODAL' | 'TABULAR';
  taskType: string;
  classes: string[];
  license?: string;
  storageUri?: string;
  versions: IDatasetVersion[];
  annotations: IAnnotationRecord[];
  tags: string[];
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const datasetSchema = new Schema<IDataset>(
  {
    datasetId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 3000 },
    modality: {
      type: String,
      enum: ['IMAGE', 'VIDEO', 'AUDIO', 'TEXT', 'MULTIMODAL', 'TABULAR'],
      default: 'IMAGE',
    },
    taskType: { type: String, default: 'Object Detection', trim: true },
    classes: { type: [String], default: [] },
    license: { type: String, default: 'Internal Proprietary' },
    storageUri: { type: String, default: '' },
    versions: {
      type: [
        {
          version: { type: String, required: true },
          sampleCount: { type: Number, default: 0 },
          storageUri: { type: String, default: '' },
          checksum: { type: String, default: '' },
          splitSummary: { type: String, default: '' },
          notes: { type: String, default: '' },
          releasedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          releasedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    annotations: {
      type: [
        {
          batchName: { type: String, required: true },
          totalItems: { type: Number, default: 0 },
          annotatedItems: { type: Number, default: 0 },
          assigneeId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
          status: {
            type: String,
            enum: ['QUEUED', 'IN_PROGRESS', 'REVIEW', 'COMPLETED'],
            default: 'QUEUED',
          },
          tool: { type: String, default: 'CVAT / Label Studio' },
          updatedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    tags: { type: [String], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'datasets', timestamps: true }
);

export const Dataset: Model<IDataset> = (mongoose.models.Dataset as Model<IDataset>) || mongoose.model<IDataset>('Dataset', datasetSchema);
