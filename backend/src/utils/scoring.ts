import mongoose, { ClientSession } from 'mongoose';

export type ComplexityLevel = 'VERY_LOW' | 'LOW' | 'MEDIUM' | 'HIGH' | 'VERY_HIGH';
export type QualityRating = 'EXCELLENT' | 'MEETS_EXPECTATIONS' | 'MINOR_CORRECTIONS' | 'NOT_ACCEPTED';

export const DEFAULT_BASE_POINTS: Record<ComplexityLevel, number> = {
  VERY_LOW: 5,
  LOW: 10,
  MEDIUM: 25,
  HIGH: 50,
  VERY_HIGH: 100,
};

export const QUALITY_FACTORS: Record<QualityRating, number> = {
  EXCELLENT: 1.1,
  MEETS_EXPECTATIONS: 1.0,
  MINOR_CORRECTIONS: 0.8,
  NOT_ACCEPTED: 0.0,
};

export function calculateEarnedPoints(basePoints: number, qualityRating: QualityRating): {
  qualityFactor: number;
  earnedPoints: number;
} {
  const qualityFactor = QUALITY_FACTORS[qualityRating];
  const earnedPoints = Math.round(basePoints * qualityFactor * 100) / 100;
  return { qualityFactor, earnedPoints };
}

export function getBasePointsForComplexity(complexity: ComplexityLevel, override?: number | null): number {
  if (typeof override === 'number' && override >= 0 && Number.isFinite(override)) {
    return override;
  }
  return DEFAULT_BASE_POINTS[complexity];
}
