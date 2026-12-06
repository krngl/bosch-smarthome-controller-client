# bosch-smarthome-controller-client

[![npm](https://img.shields.io/npm/v/@krngl/bosch-smarthome-controller-client)](https://www.npmjs.com/package/@krngl/bosch-smarthome-controller-client)
[![build & test](https://github.com/krngl/bosch-smarthome-controller-client/actions/workflows/build.yml/badge.svg)](https://github.com/krngl/bosch-smarthome-controller-client/actions/workflows/build.yml)
[![license](https://img.shields.io/npm/l/@krngl/bosch-smarthome-controller-client)](LICENSE)

A typed Node.js client for the local API of the Bosch Smart Home Controller (SHC). Use it to read rooms, devices, their states and
heating schedules, and to follow every change through long polling.

- **Typed**: responses are validated with [zod](https://zod.dev). Devices, rooms and schedules come back as plain objects with `Date` timestamps.
- **Firmware tolerant**: models, states and enum values the client doesn't know still come through, so a controller update doesn't break your code.
- **Long polling built in**: `poll()` manages the subscription and starts a new one when the controller drops it.

> [!NOTE]
> This is an unofficial project and is not affiliated with Bosch. It talks to the controller in your local network only and reads; it
> doesn't change any device.

## Installation

```sh
npm install @krngl/bosch-smarthome-controller-client
# or
yarn add @krngl/bosch-smarthome-controller-client
```

Requires Node.js 26 or newer.

## Client certificate

The controller only answers clients whose certificate it knows. Create a self-signed certificate and register it once, while the
controller is in pairing mode (press its button until the lights flash), as described in Bosch's
[local API documentation](https://github.com/BoschSmartHome/bosch-shc-api-docs). This client doesn't do the registration.

## Quick start

```ts
import { readFileSync } from 'node:fs';
import { ShcClient } from '@krngl/bosch-smarthome-controller-client';

const client = new ShcClient({
  host: '192.168.1.10',
  cert: readFileSync('client-cert.pem', 'utf8'),
  key: readFileSync('client-key.pem', 'utf8'),
});

const rooms = await client.getRooms();
const devices = await client.getDevices();
for (const device of devices) {
  const room = rooms.find((room) => room.id === device.roomId);
  console.log(`${device.name} (${device.deviceModel}) in ${room?.name ?? 'no room'}: ${device.status}`);
}
```

The controller's own certificate is signed by a Bosch CA. Pass that CA as `ca` to verify it; without it, the client doesn't check the
controller's certificate.

## Usage

### Device services and states

Each device has services (`TemperatureLevel`, `ValveTappet`, `BatteryLevel`…), and most of them carry a state. States come back as the
controller sends them: their shape depends on their `@type`. `isState` narrows one to a typed state and checks its fields:

```ts
import { isState, StateType } from '@krngl/bosch-smarthome-controller-client';

for (const service of await client.getServices()) {
  if (isState(service.state, StateType.TEMPERATURE_LEVEL)) {
    console.log(service.deviceId, `${service.state.temperature} °C`);
  }
  if (isState(service.state, StateType.VALVE_TAPPET)) {
    console.log(service.deviceId, `valve ${service.state.position} % open, ${service.state.value}`);
  }
}

const services = await client.getDeviceServices({ deviceId: 'hdm:ZigBee:0123456789abcdef' });
const humidity = await client.getDeviceService({ deviceId: 'hdm:ZigBee:0123456789abcdef', serviceId: 'HumidityLevel' });
```

States of a type the client has no schema for are still returned, with every field the controller sent. Typed states keep their
untyped fields too, so a state can be stored or forwarded unchanged.

| `StateType`             | Fields                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `TEMPERATURE_LEVEL`     | `temperature` (°C)                                                                      |
| `HUMIDITY_LEVEL`        | `humidity` (%)                                                                          |
| `VALVE_TAPPET`          | `position` (% open), `value` (`ValveTappetValue`, e.g. `VALVE_ADAPTION_SUCCESSFUL`)     |
| `CLIMATE_CONTROL`       | `setpointTemperature`, `operationMode`, `roomControlMode`, `nextChange`, `boostMode`, … |
| `TEMPERATURE_OFFSET`    | `offset`, `minOffset`, `maxOffset`, `stepSize`                                          |
| `CHILD_LOCK`            | `childLock`                                                                             |
| `SHUTTER_CONTACT`       | `value` (`OPEN` / `CLOSED`)                                                             |
| `BINARY_SWITCH`         | `on`                                                                                    |
| `MULTI_LEVEL_SWITCH`    | `level`                                                                                 |
| `POWER_METER`           | `powerConsumption` (W), `energyConsumption` (Wh)                                        |
| `COMMUNICATION_QUALITY` | `quality`                                                                               |

### Battery

The controller reports no battery percentage. The `BatteryLevel` service has no state; a fault appears on it when the battery runs low:

```ts
import { BatteryLevel, batteryLevel } from '@krngl/bosch-smarthome-controller-client';

const low = (await client.getServices())
  .filter((service) => service.id === 'BatteryLevel')
  .filter((service) => batteryLevel(service) !== BatteryLevel.OK);
```

### Heating schedules

`getSchedules()` returns the active weekly schedule of every room climate control (`roomClimateControl_<roomId>`) and smart plug. Switch
points start at `startMinutes` after midnight and hold until the next one:

```ts
import { SwitchPointType } from '@krngl/bosch-smarthome-controller-client';

for (const schedule of await client.getSchedules()) {
  for (const { day, switchPoints } of schedule.days) {
    const temperatures = switchPoints.map(({ startMinutes, value }) =>
      value.type === SwitchPointType.TEMPERATURE
        ? `${Math.floor(startMinutes / 60)}:${String(startMinutes % 60).padStart(2, '0')} ${value.temperature} °C`
        : '',
    );
    console.log(schedule.deviceId, day, temperatures.join(', '));
  }
}
```

### Following changes

The controller reports changes through long polling. `poll()` waits up to 30 seconds for events and returns them, or an empty list.
It subscribes on its first call and drops the subscription when a poll fails, so the next call starts a new one:

```ts
import { isState, PollEventType, StateType } from '@krngl/bosch-smarthome-controller-client';

while (true) {
  try {
    for (const event of await client.poll()) {
      if (event.type === PollEventType.DEVICE_SERVICE && isState(event.service.state, StateType.CLIMATE_CONTROL)) {
        console.log(event.service.deviceId, 'set to', event.service.state.setpointTemperature);
      }
    }
  } catch (error) {
    console.error(error);
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}
```

| `PollEventType`  | Carries                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| `DEVICE_SERVICE` | `service`, a changed device service                                                                         |
| `DEVICE`         | `device` and `deleted`                                                                                      |
| `ROOM`           | `room` and `deleted`                                                                                        |
| `OTHER`          | `entityType` and the raw `data`: messages, scenarios and the like, or an event that didn't match its schema |

Parsing an event never throws, so one unexpected event doesn't cost the rest of the batch. `subscribe()`, `longPoll()` and
`unsubscribe()` are there if you'd rather manage the subscription yourself.

### Errors

| Error                 | When                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `AuthenticationError` | The controller doesn't know the client certificate (HTTP 401 or 403).                                                |
| `ApiError`            | Any other error status. `status` holds the HTTP status, `errorCode` the controller's code, e.g. `ENTITY_NOT_FOUND`.  |
| `JsonRpcError`        | A long polling call failed, e.g. because the subscription expired. `code` and `rpcMessage` come from the controller. |
| `ZodError`            | A response doesn't match the documented shape.                                                                       |

## Development

```sh
yarn install
yarn test
yarn lint
yarn build
```

Publishing happens on tag push through GitHub Actions.

## License

[AGPL-3.0-or-later](LICENSE)
