import { z } from 'zod';

import { type Device, DeviceSchema } from './Device';
import { type DeviceService, DeviceServiceSchema } from './DeviceService';
import { type Room, RoomSchema } from './Room';

export enum PollEventType {
  ROOM = 'room',
  DEVICE = 'device',
  DEVICE_SERVICE = 'deviceService',
  /** any other entity (messages, scenarios, automations…), or a room, device or service that didn't match its schema */
  OTHER = 'other',
}

export type PollEvent =
  | { type: PollEventType.ROOM; room: Room; deleted: boolean }
  | { type: PollEventType.DEVICE; device: Device; deleted: boolean }
  | { type: PollEventType.DEVICE_SERVICE; service: DeviceService }
  | { type: PollEventType.OTHER; entityType: string; data: unknown };

const EnvelopeSchema = z.looseObject({ '@type': z.string(), deleted: z.boolean().optional() });

/** never throws: one event the schemas don't know must not cost the rest of the batch */
export const parsePollEvent = (data: unknown): PollEvent => {
  const envelope = EnvelopeSchema.safeParse(data);
  if (!envelope.success) {
    return { type: PollEventType.OTHER, entityType: 'unknown', data };
  }
  const entityType = envelope.data['@type'];
  const deleted = envelope.data.deleted ?? false;

  switch (entityType) {
    case 'room': {
      const room = RoomSchema.safeParse(data);
      if (room.success) return { type: PollEventType.ROOM, room: room.data, deleted };
      break;
    }
    case 'device': {
      const device = DeviceSchema.safeParse(data);
      if (device.success) return { type: PollEventType.DEVICE, device: device.data, deleted };
      break;
    }
    case 'DeviceServiceData': {
      const service = DeviceServiceSchema.safeParse(data);
      if (service.success) return { type: PollEventType.DEVICE_SERVICE, service: service.data };
      break;
    }
  }
  return { type: PollEventType.OTHER, entityType, data };
};
