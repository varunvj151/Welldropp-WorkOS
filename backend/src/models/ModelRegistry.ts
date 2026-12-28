import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IDeploymentRecord {
  environment: 'DEV' | 'STAGING' | 'EDGE' | 'PRODUCTION';
  endpointOrTarget: string;
  version: string;
  status: 'DEPLOYED' | 'ROLLED_BACK' | 'FAILED';
  notes?: string;
  deployedBy: mongoose.Types.ObjectId;
  deployedAt: Date;
}

export interface IModelRegistry extends Document {
  modelId: string;
  projectId: mongoose.Types.ObjectId;
  name: string;
  architecture: string;
  framework: string;
  taskType: string;
  currentVersion: string;
  stage: 'EXPERIMENT' | 'STAGING' | 'PRODUCTION' | 'ARCHIVED';
  artifactUri?: string;
  datasetId?: mongoose.Types.ObjectId | null;
  latestMetrics: Record<string, number>;
  deployments: IDeploymentRecord[];
  ownerId: mongoose.Types.ObjectId;
  tags: string[];
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

const modelRegistrySchema = new Schema<IModelRegistry>(
  {
    modelId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    architecture: { type: String, required: true, trim: true },
    framework: { type: String, default: 'PyTorch', trim: true },
    taskType: { type: String, default: 'Object Detection', trim: true },
    currentVersion: { type: String, default: '1.0.0' },
    stage: {
      type: String,
      enum: ['EXPERIMENT', 'STAGING', 'PRODUCTION', 'ARCHIVED'],
      default: 'EXPERIMENT',
      index: true,
    },
    artifactUri: { type: String, default: '' },
    datasetId: { type: Schema.Types.ObjectId, ref: 'Dataset', default: null },
    latestMetrics: { type: Schema.Types.Mixed, default: {} },
    deployments: {
      type: [
        {
          environment: { type: String, enum: ['DEV', 'STAGING', 'EDGE', 'PRODUCTION'], required: true },
          endpointOrTarget: { type: String, required: true },
          version: { type: String, required: true },
          status: { type: String, enum: ['DEPLOYED', 'ROLLED_BACK', 'FAILED'], default: 'DEPLOYED' },
          notes: { type: String, default: '' },
          deployedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          deployedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tags: { type: [String], default: [] },
    description: { type: String, default: '', maxlength: 3000 },
  },
  { collection: 'model_registry', timestamps: true }
);

modelRegistrySchema.index({ projectId: 1, stage: 1 });

export const ModelRegistry: Model<IModelRegistry> = (mongoose.models.ModelRegistry as Model<IModelRegistry>) || mongoose.model<IModelRegistry>('ModelRegistry', modelRegistrySchema);
