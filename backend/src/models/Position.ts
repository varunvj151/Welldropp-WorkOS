import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IPosition extends Document {
  title: string;
  code: string;
  departmentId?: mongoose.Types.ObjectId | null;
  level?: string;
  description?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const positionSchema = new Schema<IPosition>(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    level: { type: String, default: 'Mid', trim: true },
    description: { type: String, default: '', maxlength: 500 },
    active: { type: Boolean, default: true, index: true },
  },
  { collection: 'positions', timestamps: true }
);

export const Position: Model<IPosition> = (mongoose.models.Position as Model<IPosition>) || mongoose.model<IPosition>('Position', positionSchema);
