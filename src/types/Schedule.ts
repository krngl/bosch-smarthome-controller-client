import { z } from 'zod';

export enum Weekday {
  MONDAY = 'MONDAY',
  TUESDAY = 'TUESDAY',
  WEDNESDAY = 'WEDNESDAY',
  THURSDAY = 'THURSDAY',
  FRIDAY = 'FRIDAY',
  SATURDAY = 'SATURDAY',
  SUNDAY = 'SUNDAY',
}

export enum SwitchPointType {
  /** a room climate control's target temperature */
  TEMPERATURE = 'temperature',
  /** a room climate control's comfort or eco level, on older firmware */
  TEMPERATURE_LEVEL = 'temperatureLevel',
  /** a smart plug's on/off */
  SWITCH_STATE = 'switchState',
  UNKNOWN = 'unknown',
}

const SwitchPointValueSchema = z.union([
  z
    .object({ '@type': z.literal('temperatureSwitchPointValue'), temperature: z.number() })
    .transform(({ temperature }) => ({ type: SwitchPointType.TEMPERATURE as const, temperature })),
  z
    .object({ '@type': z.literal('temperatureLevelSwitchPointValue'), temperatureLevel: z.string() })
    .transform(({ temperatureLevel }) => ({ type: SwitchPointType.TEMPERATURE_LEVEL as const, temperatureLevel })),
  z
    .object({ '@type': z.literal('switchStateSwitchPointValue'), switchState: z.string() })
    .transform(({ switchState }) => ({ type: SwitchPointType.SWITCH_STATE as const, on: switchState === 'ON' })),
  z.looseObject({ '@type': z.string() }).transform((value) => ({ type: SwitchPointType.UNKNOWN as const, value })),
]);

export type SwitchPointValue = z.infer<typeof SwitchPointValueSchema>;

const SwitchPointSchema = z
  .object({
    startTimeMinutes: z.number().int(),
    value: SwitchPointValueSchema,
  })
  .transform(({ startTimeMinutes, value }) => ({
    /** minutes after midnight, controller local time */
    startMinutes: startTimeMinutes,
    value,
  }));

export type SwitchPoint = z.infer<typeof SwitchPointSchema>;

const ScheduleBodySchema = z
  .object({
    id: z.string(),
    profiles: z.array(
      z.object({
        day: z.enum(Weekday),
        switchPoints: z.array(SwitchPointSchema),
      }),
    ),
  })
  .transform(({ id, profiles }) => ({ id, days: profiles }));

/** `/smarthome/schedule` answers with the active schedule of every device that has one, keyed by device id */
export const SchedulesSchema = z
  .record(z.string(), ScheduleBodySchema)
  .transform((schedules) => Object.entries(schedules).map(([deviceId, schedule]) => ({ deviceId, ...schedule })));

/** The weekly schedule a device runs: for each day, the switch points in the order they apply. */
export type Schedule = z.infer<typeof SchedulesSchema>[number];
