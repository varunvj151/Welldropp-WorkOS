import mongoose, { Document, Model, Schema } from 'mongoose';

export type ProjectCategory =
  | 'CLIENT_SOFTWARE'
  | 'INTERNAL_SOFTWARE'
  | 'RESEARCH_AND_DEVELOPMENT'
  | 'COMPUTER_VISION'
  | 'AI_ML'
  | 'MAINTENANCE'
  | (string & {});

export type ProjectStatus =
  | 'PROPOSAL'
  | 'PLANNING'
  | 'ACTIVE'
  | 'ON_HOLD'
  | 'REVIEW'
  | 'COMPLETED'
  | 'ARCHIVED';

export interface IProjectDocument {
  title: string;
  url: string;
  storageKey?: string;
  storageProvider?: 's3' | 'local';
  mimeType?: string;
  sizeBytes?: number;
  uploadedBy: mongoose.Types.ObjectId;
  uploadedAt: Date;
}

export interface IProject extends Document {
  projectId: string;
  name: string;
  description: string;
  category: ProjectCategory;
  status: ProjectStatus;
  ownerId: mongoose.Types.ObjectId;
  contributorIds: mongoose.Types.ObjectId[];
  assignedTeamIds: mongoose.Types.ObjectId[];
  startDate?: Date | null;
  endDate?: Date | null;
  progress: number;
  documents: IProjectDocument[];
  tags: string[];
  clientName?: string;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const projectDocSchema = new Schema<IProjectDocument>(
  {
    title: { type: String, required: true, trim: true },
    url: { type: String, required: true },
    storageKey: { type: String, default: '' },
    storageProvider: { type: String, enum: ['s3', 'local'], default: 'local' },
    mimeType: { type: String, default: 'application/octet-stream' },
    sizeBytes: { type: Number, default: 0 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const projectSchema = new Schema<IProject>(
  {
    projectId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 4000 },
    category: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 40,
      default: 'INTERNAL_SOFTWARE',
      index: true,
    },
    status: {
      type: String,
      enum: ['PROPOSAL', 'PLANNING', 'ACTIVE', 'ON_HOLD', 'REVIEW', 'COMPLETED', 'ARCHIVED'],
      default: 'PLANNING',
      index: true,
    },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    contributorIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    assignedTeamIds: [{ type: Schema.Types.ObjectId, ref: 'Team' }],
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    documents: { type: [projectDocSchema], default: [] },
    tags: { type: [String], default: [] },
    clientName: { type: String, trim: true, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'projects', timestamps: true }
);

projectSchema.index({ status: 1, category: 1 });
projectSchema.index({ assignedTeamIds: 1 });
projectSchema.index({ contributorIds: 1 });
projectSchema.index({ name: 'text', description: 'text', projectId: 'text' });

export const Project: Model<IProject> = (mongoose.models.Project as Model<IProject>) || mongoose.model<IProject>('Project', projectSchema);
