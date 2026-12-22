import { triggerRun } from './picks-trigger.mjs';

// 5:33 AM MDT (UTC-6) = 11:33 UTC | 4:33 AM MST in winter
export default async (req, context) => triggerRun('early-morning', context);

export const config = { schedule: '33 11 * * 1-5' };
