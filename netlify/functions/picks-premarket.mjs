import { triggerRun } from './picks-trigger.mjs';

// 6:30 AM MDT (UTC-6) = 12:30 UTC | 5:30 AM MST in winter
export default async (req, context) => triggerRun('pre-market', context);

export const config = { schedule: '30 12 * * 1-5' };
