import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IDeviceToken extends Document {
  userId: mongoose.Types.ObjectId;
  token: string;
  sid?: string;
  platform: 'android' | 'ios';
  deviceId?: string;
  deviceName?: string;
  appVersion?: string;
  tokenType: 'fcm' | 'expo';
  active: boolean;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const deviceTokenSchema = new Schema<IDeviceToken>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sid: String,
    token: { type: String, required: true, unique: true, trim: true },
    platform: { type: String, enum: ['android', 'ios'], default: 'android' },
    deviceId: { type: String, default: '', trim: true },
    deviceName: { type: String, default: '', trim: true },
    appVersion: { type: String, default: '1.0.0', trim: true },
    tokenType: { type: String, enum: ['fcm', 'expo'], default: 'fcm' },
    active: { type: Boolean, default: true, index: true },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { collection: 'device_tokens', timestamps: true }
);

deviceTokenSchema.index({ userId: 1, active: 1 });

export const DeviceToken: Model<IDeviceToken> = (mongoose.models.DeviceToken as Model<IDeviceToken>) || mongoose.model<IDeviceToken>('DeviceToken', deviceTokenSchema);
