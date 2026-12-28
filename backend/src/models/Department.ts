import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IDepartment extends Document {
  code: string;
  name: string;
  description?: string;
  headUserId?: mongoose.Types.ObjectId | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const departmentSchema = new Schema<IDepartment>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    headUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    active: { type: Boolean, default: true, index: true },
  },
  { collection: 'departments', timestamps: true }
);

export const Department: Model<IDepartment> = (mongoose.models.Department as Model<IDepartment>) || mongoose.model<IDepartment>('Department', departmentSchema);
