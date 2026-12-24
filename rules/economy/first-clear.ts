/**
 * Reward multiplier for a first clear measured against a schedule: earlier than scheduled, on the scheduled day, or
 * later. The game supplies the three multipliers.
 */
export function firstClearMultiplier(clearDay: number, scheduledDay: number, multipliers: { early: number; onTime: number; late: number }): number {
  return clearDay < scheduledDay ? multipliers.early : clearDay === scheduledDay ? multipliers.onTime : multipliers.late;
}
