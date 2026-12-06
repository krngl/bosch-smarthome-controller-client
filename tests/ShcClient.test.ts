import { Agent } from 'node:https';
import axios, { type AxiosRequestConfig } from 'axios';
import { ZodError } from 'zod';

import {
  ApiError,
  AuthenticationError,
  BatteryLevel,
  batteryLevel,
  DeviceModel,
  DeviceStatus,
  isState,
  JsonRpcError,
  PollEventType,
  ShcClient,
  StateType,
  SwitchPointType,
  Url,
  ValveTappetValue,
  Weekday,
} from '../src';
import getDevices from './fixtures/getDevices.json';
import getRooms from './fixtures/getRooms.json';
import getSchedules from './fixtures/getSchedules.json';
import getServices from './fixtures/getServices.json';
import longPoll from './fixtures/longPoll.json';

jest.mock('axios', () => {
  const instance = { request: jest.fn() };
  return { __esModule: true, default: { create: jest.fn(() => instance) }, instance };
});

const request = (jest.requireMock('axios') as { instance: { request: jest.Mock } }).instance.request;

const respond = (data: unknown, status = 200) => request.mockResolvedValueOnce({ status, data });

const lastRequest = (): AxiosRequestConfig => request.mock.calls[request.mock.calls.length - 1][0];

describe('ShcClient', () => {
  const client = new ShcClient({ host: '192.0.2.10', cert: 'CERT', key: 'KEY' });

  afterEach(() => {
    request.mockReset();
  });

  describe('connection', () => {
    it('should connect to port 8444 with the client certificate', () => {
      // when
      new ShcClient({ host: '192.0.2.10', cert: 'CERT', key: 'KEY' });

      // then
      const config = jest.mocked(axios.create).mock.calls.at(-1)?.[0];
      expect(config?.baseURL).toBe('https://192.0.2.10:8444');
      expect(config?.httpsAgent).toBeInstanceOf(Agent);
      expect(config?.httpsAgent.options).toEqual(expect.objectContaining({ cert: 'CERT', key: 'KEY', rejectUnauthorized: false }));
    });

    it('should verify the controller against the given CA, but not its host name', () => {
      // when
      new ShcClient({ host: '192.0.2.10', port: 8443, cert: 'CERT', key: 'KEY', ca: 'CA' });

      // then
      const config = jest.mocked(axios.create).mock.calls.at(-1)?.[0];
      expect(config?.baseURL).toBe('https://192.0.2.10:8443');
      expect(config?.httpsAgent.options.ca).toBe('CA');
      expect(config?.httpsAgent.options.rejectUnauthorized).toBeUndefined();
      expect(config?.httpsAgent.options.checkServerIdentity()).toBeUndefined();
    });
  });

  describe('errors', () => {
    it('should throw AuthenticationError when the certificate is rejected', async () => {
      // given
      respond({ errorCode: 'NOT_AUTHORIZED' }, 401);

      // when / then
      await expect(client.getRooms()).rejects.toThrow(AuthenticationError);
    });

    it('should throw ApiError with status and error code', async () => {
      // given
      respond({ '@type': 'JsonRestExceptionResponseEntity', errorCode: 'ENTITY_NOT_FOUND', statusCode: 404 }, 404);

      // when
      const error = await client.getDevice({ deviceId: 'nope' }).catch((error: unknown) => error);

      // then
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toEqual(expect.objectContaining({ status: 404, errorCode: 'ENTITY_NOT_FOUND' }));
    });

    it('should throw ZodError when a response does not match the schema', async () => {
      // given
      respond([{ id: 'hz_1' }]);

      // when / then
      await expect(client.getRooms()).rejects.toThrow(ZodError);
    });
  });

  describe('rooms', () => {
    it('should read the humidity from the extended properties', async () => {
      // given
      respond(getRooms);

      // when
      const rooms = await client.getRooms();

      // then
      expect(lastRequest()).toEqual({ method: 'GET', url: Url.ROOMS });
      expect(rooms).toHaveLength(4);
      expect(rooms[0]).toEqual({ id: 'hz_1', name: 'Bedroom', iconId: 'icon_room_bedroom', humidity: 59.41 });
      expect(rooms[1].humidity).toBeNull();
    });

    it('should get a room by id', async () => {
      // given
      respond(getRooms[3]);

      // when
      const room = await client.getRoom({ roomId: 'hz_3' });

      // then
      expect(lastRequest().url).toBe('/smarthome/rooms/hz_3');
      expect(room.name).toBe('Living room');
    });
  });

  describe('devices', () => {
    it('should parse devices', async () => {
      // given
      respond(getDevices);

      // when
      const devices = await client.getDevices();

      // then
      expect(devices).toHaveLength(getDevices.length);
      const thermostat = devices.find((device) => device.deviceModel === DeviceModel.RTH2_BAT);
      expect(thermostat).toEqual(
        expect.objectContaining({
          id: 'hdm:ZigBee:00000000a11ce005',
          name: 'Room thermostat',
          status: DeviceStatus.UNAVAILABLE,
          roomId: 'hz_1',
          parentDeviceId: 'roomClimateControl_hz_1',
          deviceServiceIds: expect.arrayContaining(['HumidityLevel', 'BatteryLevel']),
          installedAt: expect.any(Date),
        }),
      );
    });

    it('should leave the installation time empty for virtual devices', async () => {
      // given
      respond(getDevices);

      // when
      const devices = await client.getDevices();

      // then
      const climateControl = devices.find((device) => device.id === 'roomClimateControl_hz_3');
      expect(climateControl?.installedAt).toBeNull();
      expect(climateControl?.childDeviceIds).toHaveLength(4);
    });

    it('should accept device models and statuses it does not know', async () => {
      // given
      respond({ ...getDevices[0], deviceModel: 'SMOKE_DETECTOR_3000', status: 'PAIRING' });

      // when
      const device = await client.getDevice({ deviceId: 'hdm:ZigBee:00000000a11ce001' });

      // then
      expect(lastRequest().url).toBe('/smarthome/devices/hdm%3AZigBee%3A00000000a11ce001');
      expect(device.deviceModel).toBe('SMOKE_DETECTOR_3000');
      expect(device.status).toBe('PAIRING');
    });
  });

  describe('device services', () => {
    it('should narrow a state to its type', async () => {
      // given
      respond(getServices);

      // when
      const services = await client.getServices();

      // then
      const valve = services.find((service) => service.id === 'ValveTappet');
      expect(isState(valve?.state, StateType.VALVE_TAPPET)).toBe(true);
      expect(isState(valve?.state, StateType.TEMPERATURE_LEVEL)).toBe(false);
      if (isState(valve?.state, StateType.VALVE_TAPPET)) {
        expect(valve.state.position).toBe(0);
        expect(valve.state.value).toBe(ValveTappetValue.VALVE_ADAPTION_SUCCESSFUL);
        // fields not typed here stay on the state
        expect(valve.state.thresholdForIgnoringValve).toBe(5);
      }
      const humidity = services.find((service) => service.id === 'HumidityLevel' && service.state);
      expect(isState(humidity?.state, StateType.HUMIDITY_LEVEL) && humidity.state.humidity).toBe(51.77);
    });

    it('should not narrow a state that lacks the typed fields', () => {
      expect(isState({ '@type': StateType.VALVE_TAPPET, position: 'half' }, StateType.VALVE_TAPPET)).toBe(false);
      expect(isState(null, StateType.VALVE_TAPPET)).toBe(false);
    });

    it('should read the battery level from the faults', async () => {
      // given
      const battery = getServices.find((service) => service.id === 'BatteryLevel');
      respond([battery, { ...battery, faults: { entries: [{ type: 'LOW_BATTERY', category: 'WARNING' }] } }]);

      // when
      const [ok, low] = await client.getServices();

      // then
      expect(ok.state).toBeNull();
      expect(ok.faults).toEqual([]);
      expect(batteryLevel(ok)).toBe(BatteryLevel.OK);
      expect(low.faults).toEqual([{ type: 'LOW_BATTERY', category: 'WARNING' }]);
      expect(batteryLevel(low)).toBe(BatteryLevel.LOW_BATTERY);
    });

    it('should get the services of one device', async () => {
      // given
      const deviceId = 'hdm:ZigBee:00000000a11ce004';
      respond(getServices.filter((service) => service.deviceId === deviceId));

      // when
      const services = await client.getDeviceServices({ deviceId });

      // then
      expect(lastRequest().url).toBe('/smarthome/devices/hdm%3AZigBee%3A00000000a11ce004/services');
      expect(services.map((service) => service.id)).toEqual(expect.arrayContaining(['ValveTappet', 'TemperatureLevel', 'BatteryLevel']));
    });

    it('should get one service of a device', async () => {
      // given
      respond(getServices.find((service) => service.id === 'TemperatureLevel'));

      // when
      const service = await client.getDeviceService({ deviceId: 'roomClimateControl_hz_3', serviceId: 'TemperatureLevel' });

      // then
      expect(lastRequest().url).toBe('/smarthome/devices/roomClimateControl_hz_3/services/TemperatureLevel');
      expect(isState(service.state, StateType.TEMPERATURE_LEVEL)).toBe(true);
    });
  });

  describe('schedules', () => {
    it('should list the schedules with their device', async () => {
      // given
      respond(getSchedules);

      // when
      const schedules = await client.getSchedules();

      // then
      expect(lastRequest()).toEqual({ method: 'GET', url: Url.SCHEDULES });
      expect(schedules.map((schedule) => schedule.deviceId)).toEqual([
        'hdm:ZigBee:00000000a11ce007',
        'roomClimateControl_hz_2',
        'roomClimateControl_hz_1',
        'roomClimateControl_hz_3',
      ]);
      const livingRoom = schedules[3];
      expect(livingRoom.days).toHaveLength(7);
      expect(livingRoom.days[0]).toEqual({
        day: Weekday.MONDAY,
        switchPoints: [
          { startMinutes: 0, value: { type: SwitchPointType.TEMPERATURE, temperature: 20 } },
          { startMinutes: 450, value: { type: SwitchPointType.TEMPERATURE, temperature: 21 } },
          { startMinutes: 1320, value: { type: SwitchPointType.TEMPERATURE, temperature: 20 } },
        ],
      });
      expect(schedules[0].days[0].switchPoints[0].value).toEqual({ type: SwitchPointType.SWITCH_STATE, on: false });
    });

    it('should keep switch points of a type it does not know', async () => {
      // given
      const value = { '@type': 'brightnessSwitchPointValue', brightness: 40 };
      respond({ plug: { id: 's1', profiles: [{ day: 'MONDAY', switchPoints: [{ startTimeMinutes: 60, value }] }] } });

      // when
      const [schedule] = await client.getSchedules();

      // then
      expect(schedule.days[0].switchPoints[0].value).toEqual({ type: SwitchPointType.UNKNOWN, value });
    });
  });

  describe('long polling', () => {
    it('should subscribe to all events', async () => {
      // given
      respond({ result: 'sub-1', jsonrpc: '2.0' });

      // when
      const subscriptionId = await client.subscribe();

      // then
      expect(subscriptionId).toBe('sub-1');
      expect(lastRequest()).toEqual(
        expect.objectContaining({
          method: 'POST',
          url: Url.JSON_RPC,
          data: { jsonrpc: '2.0', method: 'RE/subscribe', params: ['com/bosch/sh/remote/*', null] },
        }),
      );
    });

    it('should wait the poll time on top of the request timeout', async () => {
      // given
      respond({ result: [], jsonrpc: '2.0' });

      // when
      const events = await client.longPoll({ subscriptionId: 'sub-1', timeoutSeconds: 20 });

      // then
      expect(events).toEqual([]);
      expect(lastRequest().data).toEqual({ jsonrpc: '2.0', method: 'RE/longPoll', params: ['sub-1', 20] });
      expect(lastRequest().timeout).toBe(30000);
    });

    it('should sort the events by entity', async () => {
      // given
      respond({ result: longPoll, jsonrpc: '2.0' });

      // when
      const events = await client.longPoll({ subscriptionId: 'sub-1' });

      // then
      expect(events.map((event) => event.type)).toEqual([
        PollEventType.DEVICE_SERVICE,
        PollEventType.DEVICE,
        PollEventType.DEVICE_SERVICE,
        PollEventType.OTHER,
        PollEventType.DEVICE_SERVICE,
        PollEventType.DEVICE_SERVICE,
      ]);
      const [climate, device, battery, message, linking] = events;
      expect(climate.type === PollEventType.DEVICE_SERVICE && isState(climate.service.state, StateType.CLIMATE_CONTROL)).toBe(true);
      if (climate.type === PollEventType.DEVICE_SERVICE && isState(climate.service.state, StateType.CLIMATE_CONTROL)) {
        expect(climate.service.state.setpointTemperature).toBe(21);
        expect(climate.service.state.nextChange?.nextSetpointTemperature).toBe(20);
        expect(climate.service.faults.map((fault) => fault.type)).toEqual(['DEVICE_UNAVAILABLE', 'DEVICE_UNAVAILABLE']);
      }
      expect(device).toEqual(
        expect.objectContaining({ type: PollEventType.DEVICE, deleted: false, device: expect.objectContaining({ name: 'Radiator II' }) }),
      );
      expect(battery.type === PollEventType.DEVICE_SERVICE && battery.service.state).toBeNull();
      expect(message).toEqual(expect.objectContaining({ type: PollEventType.OTHER, entityType: 'message' }));
      // a state type without a schema here is kept as sent
      expect(linking.type === PollEventType.DEVICE_SERVICE && linking.service.state?.['@type']).toBe('linkingState');
    });

    it('should keep an event that does not match its schema as other', async () => {
      // given
      const broken = { '@type': 'device', id: 'hdm:ZigBee:1' };
      respond({ result: [broken, 'garbage'], jsonrpc: '2.0' });

      // when
      const events = await client.longPoll({ subscriptionId: 'sub-1' });

      // then
      expect(events).toEqual([
        { type: PollEventType.OTHER, entityType: 'device', data: broken },
        { type: PollEventType.OTHER, entityType: 'unknown', data: 'garbage' },
      ]);
    });

    it('should report a deleted device', async () => {
      // given
      respond({ result: [{ ...getDevices[0], '@type': 'device', deleted: true }], jsonrpc: '2.0' });

      // when
      const [event] = await client.longPoll({ subscriptionId: 'sub-1' });

      // then
      expect(event).toEqual(expect.objectContaining({ type: PollEventType.DEVICE, deleted: true }));
    });

    it('should throw JsonRpcError when the subscription expired', async () => {
      // given
      respond({ jsonrpc: '2.0', error: { code: -32001, message: 'No subscription with id: sub-1' } });

      // when
      const error = await client.longPoll({ subscriptionId: 'sub-1' }).catch((error: unknown) => error);

      // then
      expect(error).toBeInstanceOf(JsonRpcError);
      expect(error).toEqual(expect.objectContaining({ method: 'RE/longPoll', code: -32001 }));
    });

    it('should unsubscribe', async () => {
      // given
      respond({ result: null, jsonrpc: '2.0' });

      // when
      await client.unsubscribe({ subscriptionId: 'sub-1' });

      // then
      expect(lastRequest().data).toEqual({ jsonrpc: '2.0', method: 'RE/unsubscribe', params: ['sub-1'] });
    });
  });

  describe('poll', () => {
    const methods = () => request.mock.calls.map(([config]) => [config.data.method, config.data.params[0]]);

    it('should subscribe once and reuse the subscription', async () => {
      // given
      const polling = new ShcClient({ host: '192.0.2.10', cert: 'CERT', key: 'KEY' });
      respond({ result: 'sub-1', jsonrpc: '2.0' });
      respond({ result: [], jsonrpc: '2.0' });
      respond({ result: longPoll, jsonrpc: '2.0' });

      // when
      await polling.poll();
      const events = await polling.poll();

      // then
      expect(events).toHaveLength(longPoll.length);
      expect(methods()).toEqual([
        ['RE/subscribe', 'com/bosch/sh/remote/*'],
        ['RE/longPoll', 'sub-1'],
        ['RE/longPoll', 'sub-1'],
      ]);
    });

    it('should subscribe again after a failed poll', async () => {
      // given
      const polling = new ShcClient({ host: '192.0.2.10', cert: 'CERT', key: 'KEY' });
      respond({ result: 'sub-1', jsonrpc: '2.0' });
      respond({ jsonrpc: '2.0', error: { code: -32001, message: 'No subscription with id: sub-1' } });
      respond({ result: 'sub-2', jsonrpc: '2.0' });
      respond({ result: [], jsonrpc: '2.0' });

      // when
      await expect(polling.poll()).rejects.toThrow(JsonRpcError);
      await polling.poll();

      // then
      expect(methods()).toEqual([
        ['RE/subscribe', 'com/bosch/sh/remote/*'],
        ['RE/longPoll', 'sub-1'],
        ['RE/subscribe', 'com/bosch/sh/remote/*'],
        ['RE/longPoll', 'sub-2'],
      ]);
    });
  });
});
