import { z } from 'zod';

import { known, nullish } from './common';

/** device models seen on controllers; others pass as plain strings */
export enum DeviceModel {
  /** radiator thermostat */
  TRV = 'TRV',
  /** radiator thermostat II */
  TRV_GEN2 = 'TRV_GEN2',
  /** room thermostat II, battery powered */
  RTH2_BAT = 'RTH2_BAT',
  /** room thermostat II, 230 V */
  RTH2_230 = 'RTH2_230',
  /** the virtual device that controls the heating of a room */
  ROOM_CLIMATE_CONTROL = 'ROOM_CLIMATE_CONTROL',
  /** door/window contact II */
  SWD2 = 'SWD2',
  SWD2_DUAL = 'SWD2_DUAL',
  SWD2_PLUS = 'SWD2_PLUS',
  PLUG_COMPACT = 'PLUG_COMPACT',
  PSM = 'PSM',
  HUE_BRIDGE = 'HUE_BRIDGE',
  HUE_BRIDGE_MANAGER = 'HUE_BRIDGE_MANAGER',
  HUE_LIGHT = 'HUE_LIGHT',
  HUE_LIGHT_ROOM_CONTROL = 'HUE_LIGHT_ROOM_CONTROL',
  INTRUSION_DETECTION_SYSTEM = 'INTRUSION_DETECTION_SYSTEM',
  PRESENCE_SIMULATION_SERVICE = 'PRESENCE_SIMULATION_SERVICE',
  VENTILATION_SERVICE = 'VENTILATION_SERVICE',
}

export enum DeviceStatus {
  AVAILABLE = 'AVAILABLE',
  UNAVAILABLE = 'UNAVAILABLE',
  UNDEFINED = 'UNDEFINED',
}

export const DeviceSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    deviceModel: known<DeviceModel>(),
    status: known<DeviceStatus>(),
    manufacturer: nullish(z.string()),
    serial: nullish(z.string()),
    profile: nullish(z.string()),
    iconId: nullish(z.string()),
    roomId: nullish(z.string()),
    rootDeviceId: nullish(z.string()),
    parentDeviceId: nullish(z.string()),
    childDeviceIds: z.array(z.string()).default([]),
    deviceServiceIds: z.array(z.string()).default([]),
    installationTimestamp: nullish(z.number()),
  })
  .transform(({ installationTimestamp, ...device }) => ({
    ...device,
    /** virtual devices report no installation time */
    installedAt: installationTimestamp ? new Date(installationTimestamp) : null,
  }));

export type Device = z.infer<typeof DeviceSchema>;
