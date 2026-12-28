import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ITeamMembership extends Document {
  teamId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  isPrimary: boolean;
  roleInTeam: string;
  joinedAt: Date;
  leftAt?: Date | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const teamMembershipSchema = new Schema<ITeamMembership>(
  {
    teamId: { type: Schema.Types.ObjectId, ref: 'Team', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    isPrimary: { type: Boolean, default: false },
    roleInTeam: { type: String, default: 'Member', trim: true },
    joinedAt: { type: Date, default: Date.now },
    leftAt: { type: Date, default: null },
    active: { type: Boolean, default: true, index: true },
  },
  { collection: 'team_memberships', timestamps: true }
);

teamMembershipSchema.index({ teamId: 1, userId: 1 }, { unique: true });
teamMembershipSchema.index({ userId: 1, active: 1, isPrimary: 1 });

export const TeamMembership: Model<ITeamMembership> = (mongoose.models.TeamMembership as Model<ITeamMembership>) || mongoose.model<ITeamMembership>('TeamMembership', teamMembershipSchema);
