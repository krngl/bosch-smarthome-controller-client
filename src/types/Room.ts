import { z } from 'zod';

import { nullish } from './common';

export const RoomSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    iconId: nullish(z.string()),
    extProperties: nullish(z.record(z.string(), z.string())),
  })
  .transform(({ id, name, iconId, extProperties }) => {
    const humidity = extProperties?.humidity === undefined ? Number.NaN : Number(extProperties.humidity);
    return {
      id,
      name,
      iconId,
      /** relative humidity in %, as the controller reports it for rooms with a room thermostat that measures it */
      humidity: Number.isFinite(humidity) ? humidity : null,
    };
  });

export type Room = z.infer<typeof RoomSchema>;
