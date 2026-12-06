import { z } from 'zod';

import { type Known, nullish } from './common';
import { ServiceStateSchema } from './State';

export const FaultSchema = z.object({
  type: z.string(),
  category: nullish(z.string()),
});

export type Fault = z.infer<typeof FaultSchema>;

export const DeviceServiceSchema = z
  .object({
    /** the service's id, e.g. `TemperatureLevel`; unique per device only */
    id: z.string(),
    deviceId: z.string(),
    path: z.string(),
    /** some services, e.g. `BatteryLevel`, carry no state */
    state: nullish(ServiceStateSchema),
    faults: nullish(z.object({ entries: z.array(FaultSchema).default([]) })),
    operations: z.array(z.string()).default([]),
  })
  .transform(({ faults, ...service }) => ({ ...service, faults: faults?.entries ?? [] }));

export type DeviceService = z.infer<typeof DeviceServiceSchema>;

export enum BatteryLevel {
  OK = 'OK',
  LOW_BATTERY = 'LOW_BATTERY',
  CRITICAL_LOW = 'CRITICAL_LOW',
  CRITICALLY_LOW_BATTERY = 'CRITICALLY_LOW_BATTERY',
  NOT_AVAILABLE = 'NOT_AVAILABLE',
}

/**
 * The battery level of a device from its `BatteryLevel` service. The controller reports no percentage: the service has no state,
 * and a fault appears when the battery runs low.
 */
export const batteryLevel = (service: DeviceService): Known<BatteryLevel> => service.faults[0]?.type ?? BatteryLevel.OK;
