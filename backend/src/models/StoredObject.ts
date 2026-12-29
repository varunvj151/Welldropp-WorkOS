import { Schema, model } from 'mongoose';

const schema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
  taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  provider: { type: String, enum: ['local', 's3'], required: true },
  status: { type: String, enum: ['uploading', 'ready', 'cleanup', 'removed'], required: true },
  name: { type: String, required: true },
  mimeType: { type: String, required: true },
  sizeBytes: { type: Number, required: true },
  sha256: { type: String, required: true },
}, { timestamps: true, collection: 'stored_objects' });

export const StoredObject = model('StoredObject', schema);
