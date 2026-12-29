import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IRefreshTokenEntry {
  jti: string;
  sid?: string;
  tokenHash: string;
  deviceLabel?: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface INotificationPreferences {
  pushEnabled: boolean;
  tasks: boolean;
  deadlines: boolean;
  approvals: boolean;
  announcements: boolean;
  soundEnabled: boolean;
}

export interface IUser extends Document {
  empId: string;
  email: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string;
  role: 'ADMIN' | 'WORKER';
  status: 'ACTIVE' | 'DEACTIVATED';
  departmentId?: mongoose.Types.ObjectId | null;
  positionId?: mongoose.Types.ObjectId | null;
  designation?: string;
  joinedAt: Date;
  deactivatedAt?: Date | null;
  deactivationReason?: string | null;
  skills: string[];
  passwordHash: string;
  mustChangePassword: boolean;
  passwordChangedAt?: Date | null;
  tokenVersion: number;
  refreshTokens: IRefreshTokenEntry[];
  lastLoginAt?: Date | null;
  totalPoints: number;
  notificationPrefs: INotificationPreferences;
  themePreference: 'light' | 'dark' | 'system';
  createdBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshTokenEntry>(
  {
    sid: String,
    jti: { type: String, required: true },
    tokenHash: { type: String, required: true },
    deviceLabel: { type: String, default: 'Android' },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const notificationPrefsSchema = new Schema<INotificationPreferences>(
  {
    pushEnabled: { type: Boolean, default: true },
    tasks: { type: Boolean, default: true },
    deadlines: { type: Boolean, default: true },
    approvals: { type: Boolean, default: true },
    announcements: { type: Boolean, default: true },
    soundEnabled: { type: Boolean, default: true },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    empId: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    phone: { type: String, trim: true, default: '' },
    avatarUrl: { type: String, trim: true, default: '' },
    role: { type: String, enum: ['ADMIN', 'WORKER'], required: true, default: 'WORKER', index: true },
    status: { type: String, enum: ['ACTIVE', 'DEACTIVATED'], required: true, default: 'ACTIVE', index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    positionId: { type: Schema.Types.ObjectId, ref: 'Position', default: null },
    designation: { type: String, trim: true, default: 'Software Engineer' },
    joinedAt: { type: Date, default: Date.now },
    deactivatedAt: { type: Date, default: null },
    deactivationReason: { type: String, default: null },
    skills: { type: [String], default: [] },
    passwordHash: { type: String, required: true, select: false },
    mustChangePassword: { type: Boolean, default: true },
    passwordChangedAt: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    refreshTokens: { type: [refreshTokenSchema], default: [], select: false },
    lastLoginAt: { type: Date, default: null },
    totalPoints: { type: Number, default: 0, index: true },
    notificationPrefs: { type: notificationPrefsSchema, default: () => ({}) },
    themePreference: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { collection: 'users', timestamps: true }
);

userSchema.index({ role: 1, status: 1 });
userSchema.index({ departmentId: 1, status: 1 });
userSchema.index({ fullName: 'text', empId: 'text', email: 'text', designation: 'text' });

export const User: Model<IUser> = (mongoose.models.User as Model<IUser>) || mongoose.model<IUser>('User', userSchema);
