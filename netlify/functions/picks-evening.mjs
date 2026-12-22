import { triggerRun } from './picks-trigger.mjs';

// 5:40 PM MDT (UTC-6) = 23:40 UTC | 4:40 PM MST in winter
export default async (req, context) => triggerRun('evening', context);

export const config = { schedule: '40 23 * * 1-5' };
