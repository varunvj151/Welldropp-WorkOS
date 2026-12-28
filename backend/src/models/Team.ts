import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ITeam extends Document {
  code: string;
  name: string;
  description?: string;
  departmentId?: mongoose.Types.ObjectId | null;
  leadUserId?: mongoose.Types.ObjectId | null;
  focusArea?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const teamSchema = new Schema<ITeam>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    leadUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    focusArea: { type: String, default: 'Software Engineering', trim: true },
    active: { type: Boolean, default: true, index: true },
  },
  { collection: 'teams', timestamps: true }
);

export const Team: Model<ITeam> = (mongoose.models.Team as Model<ITeam>) || mongoose.model<ITeam>('Team', teamSchema);
