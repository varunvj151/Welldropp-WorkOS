import mongoose, { ClientSession } from 'mongoose';

const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { collection: 'counters', versionKey: false }
);

const CounterModel =
  mongoose.models.Counter || mongoose.model('Counter', counterSchema);

export async function generateSequenceId(
  key: string,
  prefix: string,
  padLength = 4,
  session?: ClientSession | null
): Promise<string> {
  const doc = await CounterModel.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session: session || undefined }
  );
  const num = String(doc.seq).padStart(padLength, '0');
  return `${prefix}-${num}`;
}
