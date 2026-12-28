import mongoose, { Document, Model, Schema } from 'mongoose';
import { QualityRating } from '../utils/scoring';

export type ScoreCategory =
  | 'SOFTWARE_DEV'
  | 'RESEARCH'
  | 'COMPUTER_VISION'
  | 'AI_ML'
  | 'QA_TESTING'
  | 'DEVOPS'
  | 'DESIGN'
  | 'DOCUMENTATION'
  | 'MAINTENANCE'
  | 'ADJUSTMENT'
  | 'ACHIEVEMENT'
  | (string & {});

export interface IScoreLedger extends Document {
  userId: mongoose.Types.ObjectId;
  taskId?: mongoose.Types.ObjectId | null;
  submissionId?: mongoose.Types.ObjectId | null;
  projectId?: mongoose.Types.ObjectId | null;
  teamId?: mongoose.Types.ObjectId | null;
  entryType: 'TASK_APPROVAL' | 'MANUAL_ADJUSTMENT' | 'BONUS' | 'REVERSAL';
  category: ScoreCategory;
  basePoints: number;
  qualityRating?: QualityRating | null;
  qualityFactor: number;
  earnedPoints: number;
  timely: boolean;
  reason: string;
  awardedBy: mongoose.Types.ObjectId;
  idempotencyKey: string;
  awardedAt: Date;
  createdAt: Date;
}

const scoreLedgerSchema = new Schema<IScoreLedger>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null, index: true },
    submissionId: { type: Schema.Types.ObjectId, ref: 'TaskSubmission', default: null },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
    teamId: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    entryType: {
      type: String,
      enum: ['TASK_APPROVAL', 'MANUAL_ADJUSTMENT', 'BONUS', 'REVERSAL'],
      required: true,
    },
    category: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 40,
      default: 'SOFTWARE_DEV',
      index: true,
    },
    basePoints: { type: Number, required: true },
    qualityRating: {
      type: String,
      enum: ['EXCELLENT', 'MEETS_EXPECTATIONS', 'MINOR_CORRECTIONS', 'NOT_ACCEPTED', null],
      default: null,
    },
    qualityFactor: { type: Number, required: true, default: 1 },
    earnedPoints: { type: Number, required: true },
    timely: { type: Boolean, default: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    awardedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Strictly enforces duplicate score transaction prevention at DB level
    idempotencyKey: { type: String, required: true, unique: true, index: true },
    awardedAt: { type: Date, default: Date.now, index: true },
  },
  { collection: 'score_ledger', timestamps: { createdAt: true, updatedAt: false } }
);

// Immutable ledger guards
scoreLedgerSchema.pre('updateOne', function () {
  throw new Error('score_ledger records are immutable');
});
scoreLedgerSchema.pre('findOneAndUpdate', function () {
  throw new Error('score_ledger records are immutable');
});
scoreLedgerSchema.pre('deleteOne', function () {
  throw new Error('score_ledger records are immutable');
});
scoreLedgerSchema.pre('findOneAndDelete', function () {
  throw new Error('score_ledger records are immutable');
});

scoreLedgerSchema.index({ userId: 1, awardedAt: -1 });
scoreLedgerSchema.index({ awardedAt: -1, category: 1 });
scoreLedgerSchema.index({ teamId: 1, awardedAt: -1 });

export const ScoreLedger: Model<IScoreLedger> = (mongoose.models.ScoreLedger as Model<IScoreLedger>) || mongoose.model<IScoreLedger>('ScoreLedger', scoreLedgerSchema);
