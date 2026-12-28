import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IEmployeeAchievement extends Document {
  userId: mongoose.Types.ObjectId;
  achievementId: mongoose.Types.ObjectId;
  earnedAt: Date;
  note?: string;
}

const employeeAchievementSchema = new Schema<IEmployeeAchievement>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    achievementId: { type: Schema.Types.ObjectId, ref: 'Achievement', required: true, index: true },
    earnedAt: { type: Date, default: Date.now },
    note: { type: String, default: '' },
  },
  { collection: 'employee_achievements', timestamps: { createdAt: true, updatedAt: false } }
);

employeeAchievementSchema.index({ userId: 1, achievementId: 1 }, { unique: true });

export const EmployeeAchievement: Model<IEmployeeAchievement> = (mongoose.models.EmployeeAchievement as Model<IEmployeeAchievement>) || mongoose.model<IEmployeeAchievement>('EmployeeAchievement', employeeAchievementSchema);
