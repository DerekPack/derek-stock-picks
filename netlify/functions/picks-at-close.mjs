import { triggerRun } from './picks-trigger.mjs';

// 2:15 PM MDT (UTC-6) = 20:15 UTC | 1:15 PM MST in winter
export default async (req, context) => triggerRun('at-close', context);

export const config = { schedule: '15 20 * * 1-5' };
