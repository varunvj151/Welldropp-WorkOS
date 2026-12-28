import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IAnnouncement extends Document {
  title: string;
  body: string;
  priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
  audience: 'ALL' | 'TEAMS' | 'DEPARTMENTS';
  targetTeamIds: mongoose.Types.ObjectId[];
  targetDepartmentIds: mongoose.Types.ObjectId[];
  pinned: boolean;
  publishedBy: mongoose.Types.ObjectId;
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const announcementSchema = new Schema<IAnnouncement>(
  {
    title: { type: String, required: true, trim: true, maxlength: 180 },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    priority: { type: String, enum: ['NORMAL', 'IMPORTANT', 'URGENT'], default: 'NORMAL', index: true },
    audience: { type: String, enum: ['ALL', 'TEAMS', 'DEPARTMENTS'], default: 'ALL' },
    targetTeamIds: [{ type: Schema.Types.ObjectId, ref: 'Team' }],
    targetDepartmentIds: [{ type: Schema.Types.ObjectId, ref: 'Department' }],
    pinned: { type: Boolean, default: false },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, default: null },
  },
  { collection: 'announcements', timestamps: true }
);

announcementSchema.index({ pinned: -1, createdAt: -1 });

export const Announcement: Model<IAnnouncement> = (mongoose.models.Announcement as Model<IAnnouncement>) || mongoose.model<IAnnouncement>('Announcement', announcementSchema);
