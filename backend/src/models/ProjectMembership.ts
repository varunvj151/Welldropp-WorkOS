import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IProjectMembership extends Document {
  projectId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  roleInProject: string;
  active: boolean;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const projectMembershipSchema = new Schema<IProjectMembership>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roleInProject: { type: String, default: 'Contributor', trim: true },
    active: { type: Boolean, default: true, index: true },
    joinedAt: { type: Date, default: Date.now },
  },
  { collection: 'project_memberships', timestamps: true }
);

projectMembershipSchema.index({ projectId: 1, userId: 1 }, { unique: true });

export const ProjectMembership: Model<IProjectMembership> = (mongoose.models.ProjectMembership as Model<IProjectMembership>) || mongoose.model<IProjectMembership>('ProjectMembership', projectMembershipSchema);
