import mongoose, { Schema, Model } from 'mongoose';

// One row per AI-writer run (weekly schedule or "Generate now" in admin).
// Holds no prompts, no article bodies and no secrets — only what happened.

export interface ISeoRun {
  _id: string; // runId
  trigger: 'schedule' | 'manual';
  startedBy?: string; // admin username for manual runs
  status: 'running' | 'done' | 'partial' | 'failed';
  requested: number;
  aiModel?: string;
  created: { topicId: number; slug: string; blogId: string; score: number; flags: number }[];
  skipped: { topicId: number; reason: string }[];
  failed: { topicId: number; reason: string }[];
  failures: string[]; // run-level problems (not tied to one topic)
  inputTokens: number;
  outputTokens: number;
  startedAt: Date;
  finishedAt?: Date;
}

const SeoRunSchema = new Schema<ISeoRun>(
  {
    _id: { type: String },
    trigger: { type: String, enum: ['schedule', 'manual'], required: true },
    startedBy: String,
    status: { type: String, enum: ['running', 'done', 'partial', 'failed'], default: 'running' },
    requested: { type: Number, default: 0 },
    aiModel: String,
    created: { type: [{ topicId: Number, slug: String, blogId: String, score: Number, flags: Number, _id: false }], default: [] },
    skipped: { type: [{ topicId: Number, reason: String, _id: false }], default: [] },
    failed: { type: [{ topicId: Number, reason: String, _id: false }], default: [] },
    failures: { type: [String], default: [] },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    startedAt: { type: Date, default: () => new Date() },
    finishedAt: Date,
  },
  { collection: 'seo_runs', versionKey: false }
);

SeoRunSchema.index({ startedAt: -1 });
SeoRunSchema.index({ 'failed.topicId': 1, startedAt: -1 });

export const SeoRun: Model<ISeoRun> =
  (mongoose.models.SeoRun as Model<ISeoRun>) || mongoose.model<ISeoRun>('SeoRun', SeoRunSchema);
