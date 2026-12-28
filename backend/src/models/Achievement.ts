import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IAchievement extends Document {
  code: string;
  title: string;
  description: string;
  icon: string;
  accentColor: string;
  criteriaType: 'TASKS_COMPLETED' | 'TOTAL_POINTS' | 'EXCELLENT_STREAK' | 'RESEARCH_EXPERIMENTS' | 'CV_CONTRIBUTION' | 'CUSTOM';
  threshold: number;
  bonusPoints: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const achievementSchema = new Schema<IAchievement>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    icon: { type: String, default: 'trophy' },
    accentColor: { type: String, default: '#5678E8' },
    criteriaType: {
      type: String,
      enum: ['TASKS_COMPLETED', 'TOTAL_POINTS', 'EXCELLENT_STREAK', 'RESEARCH_EXPERIMENTS', 'CV_CONTRIBUTION', 'CUSTOM'],
      default: 'TASKS_COMPLETED',
    },
    threshold: { type: Number, default: 1, min: 0 },
    bonusPoints: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
  },
  { collection: 'achievements', timestamps: true }
);

export const Achievement: Model<IAchievement> = (mongoose.models.Achievement as Model<IAchievement>) || mongoose.model<IAchievement>('Achievement', achievementSchema);
