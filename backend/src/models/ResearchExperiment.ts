import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IResearchExperiment extends Document {
  experimentId: string;
  projectId: mongoose.Types.ObjectId;
  title: string;
  objective: string;
  hypothesis: string;
  methodology: string;
  results: string;
  findings: string;
  documentationUrl?: string;
  status: 'DRAFT' | 'ACTIVE' | 'REVIEW' | 'CONCLUDED' | 'ARCHIVED';
  metrics: Record<string, number | string>;
  attachments: {
    name: string;
    url: string;
    mimeType: string;
    sizeBytes: number;
    uploadedBy: mongoose.Types.ObjectId;
    uploadedAt: Date;
  }[];
  authorIds: mongoose.Types.ObjectId[];
  tags: string[];
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const researchExperimentSchema = new Schema<IResearchExperiment>(
  {
    experimentId: { type: String, required: true, unique: true, uppercase: true, trim: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    objective: { type: String, default: '', maxlength: 3000 },
    hypothesis: { type: String, default: '', maxlength: 3000 },
    methodology: { type: String, default: '', maxlength: 6000 },
    results: { type: String, default: '', maxlength: 6000 },
    findings: { type: String, default: '', maxlength: 4000 },
    documentationUrl: { type: String, default: '' },
    status: {
      type: String,
      enum: ['DRAFT', 'ACTIVE', 'REVIEW', 'CONCLUDED', 'ARCHIVED'],
      default: 'DRAFT',
      index: true,
    },
    metrics: { type: Schema.Types.Mixed, default: {} },
    attachments: {
      type: [
        {
          name: String,
          url: String,
          mimeType: String,
          sizeBytes: Number,
          uploadedBy: { type: Schema.Types.ObjectId, ref: 'User' },
          uploadedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    authorIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    tags: { type: [String], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'research_experiments', timestamps: true }
);

researchExperimentSchema.index({ projectId: 1, status: 1 });
researchExperimentSchema.index({ createdAt: -1 });

export const ResearchExperiment: Model<IResearchExperiment> = (mongoose.models.ResearchExperiment as Model<IResearchExperiment>) || mongoose.model<IResearchExperiment>('ResearchExperiment', researchExperimentSchema);
